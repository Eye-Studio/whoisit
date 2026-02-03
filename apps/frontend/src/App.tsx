import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { createPeerConnection, Role } from './webrtc';

import LogoSvg from './logo.svg?react';

type MatchFound = { peerId: string; role: Role };

type SignalPayload =
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'hangup' };

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || window.location.origin;

export default function App() {
  const [status, setStatus] = useState<'idle' | 'waiting' | 'in_call'>('idle');
  const [socketId, setSocketId] = useState<string>('');
  const [peerId, setPeerId] = useState<string>('');
  const [role, setRole] = useState<Role>('caller');
  const [socketReady, setSocketReady] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const socketRef = useRef<Socket | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const peerIdRef = useRef<string>('');
  useEffect(() => {
    peerIdRef.current = peerId;
  }, [peerId]);

  const autoMatchRef = useRef(true);
  const joiningRef = useRef(false);

  async function safeJoin() {
    if (!socketRef.current) return;
    if (joiningRef.current) return;
    joiningRef.current = true;
    try {
      await ensureLocalMedia();
      await join();
    } finally {
      // небольшой debounce, чтобы не заспамить сервер
      setTimeout(() => { joiningRef.current = false; }, 500);
    }
  }

  async function ensureLocalMedia() {
    if (localStreamRef.current) return localStreamRef.current;

    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;

      localVideoRef.current.onloadedmetadata = () => {
        const v = localVideoRef.current!;
        const portrait = v.videoHeight > v.videoWidth;
        setLocalPortrait(portrait);
      };
    }

    return stream;
  }

  function cleanupPeer() {
    try {
      pcRef.current?.close();
    } catch {}
    pcRef.current = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setPeerId('');
    setStatus('waiting');
  }

  async function createPC() {
    const s = socketRef.current;
    if (!s) throw new Error('socket not ready');

    const pc = createPeerConnection((remoteStream) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        // На всякий — иногда autoplay тупит
        remoteVideoRef.current.play().catch(() => {});
      }
    });

    // Логи — чтобы видеть, что реально происходит
    pc.onconnectionstatechange = () => console.log('pc.connectionState', pc.connectionState);
    pc.oniceconnectionstatechange = () => console.log('pc.iceConnectionState', pc.iceConnectionState);
    pc.onicegatheringstatechange = () => console.log('pc.iceGatheringState', pc.iceGatheringState);

    pc.onicecandidate = (ev) => {
      const to = peerIdRef.current; // ВАЖНО: ref, не state
      if (ev.candidate && to) {
        s.emit('signal', {
          to,
          payload: { type: 'ice', candidate: ev.candidate.toJSON() },
        });
      }
    };

    const stream = await ensureLocalMedia();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));

    pcRef.current = pc;
    return pc;
  }

  async function handleMatch({ peerId, role }: MatchFound) {
    console.log('match:found', peerId, role);
    setPeerId(peerId);
    setRole(role);
    setStatus('in_call');

    const pc = await createPC();

    if (role === 'caller') {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketRef.current?.emit('signal', { to: peerId, payload: { type: 'offer', sdp: offer } });
    }
  }

  async function handleSignal(from: string, payload: SignalPayload) {
    // режем мусор
    if (from !== peerIdRef.current) return;

    console.log('signal', payload.type);

    const pc = pcRef.current ?? (await createPC());

    if (payload.type === 'offer') {
      await pc.setRemoteDescription(payload.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socketRef.current?.emit('signal', { to: from, payload: { type: 'answer', sdp: answer } });
      return;
    }

    if (payload.type === 'answer') {
      await pc.setRemoteDescription(payload.sdp);
      return;
    }

    if (payload.type === 'ice') {
      try {
        await pc.addIceCandidate(payload.candidate);
      } catch (e) {
        // для MVP ок, но дальше сделаем очередь ICE
        console.log('addIceCandidate failed', e);
      }
      return;
    }

    if (payload.type === 'hangup') {
      cleanupPeer();
    }
  }

  async function join() {
    const s = socketRef.current;
    console.log('join click; connected?', s?.connected, 'id=', s?.id);

    if (!s) return;

    if (!s.connected) {
      await new Promise<void>((resolve) => s.once('connect', () => resolve()));
    }

    s.emit('join');
  }

  function next() {
    // cleanupPeer();
    setDate(Date.now());
    // socketRef.current?.emit('next');
  }

  const [date, setDate] = useState(Date.now());

  // ✅ Создаём socket ТОЛЬКО в useEffect
  useEffect(() => {
    const s = io(BACKEND_URL, {
      autoConnect: true,
      transports: ['websocket'],
    });

    socketRef.current = s;

    s.on('connect', () => {
      setSocketReady(true);
      console.log('[socket] connected', s.id);

      if (autoMatchRef.current) {
        safeJoin();
      }
    });

    s.on('disconnect', () => {
      setSocketReady(false);
      console.log('[socket] disconnected');
    });

    s.on('connect_error', (e) => {
      console.log('[socket] connect_error', e?.message || e);
    });

    s.on('ready', (data: { socketId: string }) => setSocketId(data.socketId));
    s.on('match:waiting', () => setStatus('waiting'));
    s.on('match:found', (data: MatchFound) => void handleMatch(data));
    s.on('signal', (data: { from: string; payload: SignalPayload }) => void handleSignal(data.from, data.payload));
    s.on('peer:ended', () => {
      cleanupPeer()

      if (autoMatchRef.current) {
        safeJoin();
      }
    });

    return () => {
      s.removeAllListeners();
      s.disconnect();
      socketRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const [localPortrait, setLocalPortrait] = useState(false);
  const [remoteFit, setRemoteFit] = useState<'cover' | 'contain'>('cover');

  const dotClass =
    status === 'in_call'
      ? 'dotInCall'
      : status === 'waiting'
        ? 'dotWaiting'
        : 'dotIdle';

  const [controls, showControls] = useState(true);

  return (
    <div className="stage" onClick={() => showControls(val => !val)}>
      <video ref={remoteVideoRef} className={`remoteVideo ${remoteFit} ${dotClass === 'dotInCall' ? 'visible' : ''}`} autoPlay playsInline />
      
      <div className={`localPip ${localPortrait ? 'portrait' : ''}`}>
        <video ref={localVideoRef} autoPlay playsInline muted />
      </div>

      <div className={`topBar ${controls ? 'visible' : ''}`}>
        {/* <div className="badges">
          <span className="badge">socket: {socketId || '...'}</span>
          {peerId && <span className="badge">peer: {peerId}</span>}
          {peerId && <span className="badge">role: {role}</span>}
          {!socketReady && <span className="badge">connecting…</span>}
        </div> */}
        <LogoSvg className={`logo ${dotClass !== 'dotInCall' ? 'full' : ''}`} />

        <div className={`statusDot ${dotClass}`} title={status} />
      </div>

      

      <div className={`controls ${controls ? 'visible' : ''}`}>
        {/* <button
          onClick={async () => {
            await ensureLocalMedia();
            await join();
          }}
          disabled={!socketReady}
        >
          Start / Find
        </button> */}

        <button className="kt-btn" onClick={next} disabled={!socketReady}>
          🎲
        </button>

        <button className="kt-btn" onClick={() => setRemoteFit((v) => (v === 'cover' ? 'contain' : 'cover'))}>
          🔍
        </button>

        {/* опционально: кнопка включить звук */}
        {/* <button
          className="secondary"
          onClick={() => {
            const v = remoteVideoRef.current;
            if (!v) return;
            v.muted = false;
            v.play().catch(() => {});
          }}
        >
          🔊 Sound
        </button> */}
      </div>
    </div>
  );
}