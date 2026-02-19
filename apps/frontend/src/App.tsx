import { FC, HTMLAttributes, PropsWithChildren, useContext, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { createPeerConnection, Role } from './webrtc';

import LogoSvg from './logo.svg?react';
import { MediaContext } from './context/Media.provider';

import Camera from './assets/camera-svgrepo-com.svg?react';
import CameraOff from './assets/camera-slash-svgrepo-com.svg?react';
import Mic from './assets/mic-svgrepo-com.svg?react';
import MicOff from './assets/mic-off-svgrepo-com.svg?react';
import Headphones from './assets/headphones-svgrepo-com.svg?react';
import Sound from './assets/sound-loud-filled-svgrepo-com.svg?react';
import SoundOff from './assets/sound-off-filled-svgrepo-com.svg?react';
import Play from './assets/play-svgrepo-com.svg?react';
import Stop from './assets/stop-svgrepo-com.svg?react';
import { Space } from './components/space';

type MatchFound = { peerId: string; role: Role };

type SignalPayload =
  | { type: 'offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'ice'; candidate: RTCIceCandidateInit }
  | { type: 'hangup' };

type AuthResultMessage = {
  ok: boolean;
  provider: string;
  userId: string;
};

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || window.location.origin;
const BACKEND_ORIGIN = new URL(BACKEND_URL, window.location.origin).origin;
type CurrentUser = {
  id: string;
  accounts: Array<{ provider: string }>;
};

export default function App() {
  const mediaContext = useContext(MediaContext);

  const [status, setStatus] = useState<'idle' | 'waiting' | 'in_call'>('idle');
  const [socketId, setSocketId] = useState<string>('');
  const [peerId, setPeerId] = useState<string>('');
  const [role, setRole] = useState<Role>('caller');
  const [socketReady, setSocketReady] = useState(false);

  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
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
    await mediaContext?.start();

    return mediaContext?.streamRef.current!;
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
    // pc.onconnectionstatechange = () => console.log('pc.connectionState', pc.connectionState);
    // pc.oniceconnectionstatechange = () => console.log('pc.iceConnectionState', pc.iceConnectionState);
    // pc.onicegatheringstatechange = () => console.log('pc.iceGatheringState', pc.iceGatheringState);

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
    // console.log('match:found', peerId, role);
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

    // console.log('signal', payload.type);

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
        // console.log('addIceCandidate failed', e);
      }
      return;
    }

    if (payload.type === 'hangup') {
      cleanupPeer();
    }
  }

  async function join() {
    const s = socketRef.current;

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
      // transports: ['websocket'],
      reconnection: true,
    });

    socketRef.current = s;

    s.on('connect', () => {
      setSocketReady(true);
      // console.log('[socket] connected', s.id);

      // if (autoMatchRef.current) {
      //   safeJoin();
      // }
    });

    s.on('disconnect', () => {
      setSocketReady(false);
      // console.log('[socket] disconnected');
    });

    s.on('connect_error', (e) => {
      // console.log('[socket] connect_error', e?.message || e);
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

  const [remoteFit, setRemoteFit] = useState<'cover' | 'contain'>('cover');

  const dotClass =
    status === 'in_call'
      ? 'dotInCall'
      : status === 'waiting'
        ? 'dotWaiting'
        : 'dotIdle';

  const [controls, showControls] = useState(true);

  const [sinkId, setSinkId] = useState<string>('default');
  const [authOpen, setAuthOpen] = useState(false);
  const [authUser, setAuthUser] = useState<CurrentUser | null>(null);

  // Чтобы понимать, был ли автосвитч уже сделан
  const autoSwitchedRef = useRef(false);

  async function applySink(deviceId: string) {
    const el = remoteVideoRef.current; // можно и video, audio часть тоже туда
    if (!el) return;

    // setSinkId не везде существует
    const anyEl = el as any;
    if (typeof anyEl.setSinkId !== 'function') {
      return;
    }

    await anyEl.setSinkId(deviceId);
    setSinkId(deviceId);
  }

  const [silence, setSilence] = useState(true);

  useEffect(() => {
    if (status === 'in_call') {
      setSilence(!!remoteVideoRef.current?.muted);
      return;
    }
  }, [status]);

  useEffect(() => {
    mediaContext?.setOnVideoTrackChanged?.((newTrack) => {
      const pc = pcRef.current;
      if (!pc) return;
      const sender = pc.getSenders().find(s => s.track?.kind === 'video');
      sender?.replaceTrack(newTrack);
    });

    mediaContext?.setOnAudioTrackChanged?.((newTrack) => {
      const pc = pcRef.current;
      if (!pc) return;

      const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender) {
        sender.replaceTrack(newTrack);
        // console.log('[audio] sender replaced:', newTrack.label);
      }
    });
  }, [mediaContext]);

  const [showSelfVideo, setShowSelfVideo] = useState(true);
  const authProviders = [
    { id: 'yandex', label: 'Yandex' },
    { id: 'google', label: 'Google' },
    { id: 'vk', label: 'VK' },
  ] as const;

  async function loadCurrentUser() {
    const res = await fetch(`${BACKEND_URL}/api/user`, {
      credentials: 'include',
    });
    if (!res.ok) return;
    const json = await res.json();
    setAuthUser((json.user as CurrentUser | null) || null);
  }

  async function applyAuthResult() {
    await loadCurrentUser();
    setAuthOpen(false);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth') !== 'success') return;

    if (window.opener && window.opener !== window) {
      window.opener.postMessage(
        {
          ok: true,
          provider: params.get('provider') || '',
          userId: params.get('userId') || '',
        } as AuthResultMessage,
        window.location.origin,
      );
      window.close();
      return;
    }

    void applyAuthResult();
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  useEffect(() => {
    void loadCurrentUser();
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent<AuthResultMessage>) => {
      if (event.origin !== window.location.origin && event.origin !== BACKEND_ORIGIN) return;
      const data = event.data;
      if (!data?.ok || !data.provider || !data.userId) return;
      void applyAuthResult();
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function startAuth(provider: string) {
    const popup = window.open(
      `${BACKEND_URL}/auth/${provider}`,
      'whoisit_oauth',
      'popup=yes,width=520,height=720,noopener,noreferrer',
    );

    if (!popup) {
      window.location.href = `${BACKEND_URL}/auth/${provider}`;
      return;
    }

    setAuthOpen(false);
  }

  return (
    <div className="stage" onClick={() => showControls(val => !val)}>
      <Space />
      <video ref={remoteVideoRef} className={`remoteVideo ${remoteFit} ${dotClass === 'dotInCall' ? 'visible' : ''}`} autoPlay playsInline />
      
      <div className={`localPip ${mediaContext?.portrait ? 'portrait' : ''} ${mediaContext?.started && showSelfVideo ? 'visible' : ''}`}>
        <video ref={mediaContext?.myVideoRef} autoPlay playsInline muted />
      </div>

      <div className={`topBar`}>
        {/* <div className="badges">
          <span className="badge">socket: {socketId || '...'}</span>
          {peerId && <span className="badge">peer: {peerId}</span>}
          {peerId && <span className="badge">role: {role}</span>}
          {!socketReady && <span className="badge">connecting…</span>}
        </div> */}
        <LogoSvg className={`logo ${controls ? 'visible' : ''} ${dotClass !== 'dotInCall' ? 'full' : ''}`} />

        <div className="topActions">
          <button
            className="authTrigger"
            onClick={() => setAuthOpen(true)}
          >
            {authUser ? `Вошел: ${authUser.accounts?.[0]?.provider || 'user'}` : 'Войти'}
          </button>
          <div className={`statusDot ${controls ? 'visible' : ''} ${dotClass}`} title={status} />
        </div>
      </div>

      {authOpen && (
        <div
          className="authOverlay"
          onClick={(e) => {
            e.stopPropagation();
            setAuthOpen(false);
          }}
        >
          <div className="authModal" onClick={(e) => e.stopPropagation()}>
            <div className="authHeader">
              <span className="authTitle">Вход</span>
              <button className="authClose" onClick={() => setAuthOpen(false)}>×</button>
            </div>
            <div className="authButtons">
              {authProviders.map((provider) => (
                <button
                  key={provider.id}
                  className={`authProvider authProvider-${provider.id}`}
                  onClick={() => startAuth(provider.id)}
                >
                  {provider.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      

      <div className={`controls ${controls ? 'visible' : ''}`} onClick={e => e.stopPropagation()}>
        {/* <button
          onClick={async () => {
            await ensureLocalMedia();
            await join();
          }}
          disabled={!socketReady}
        >
          Start / Find
        </button> */}

        {/* <button className="kt-btn" onClick={next} disabled={!socketReady}>
          🎲
        </button> */}

        {status === 'idle' && (
          <button className="kt-btn" onClick={() => safeJoin()}>
            <Play className="icon" />
          </button>
        )}
        
        {status !== 'idle' && (
          <button className="kt-btn" onClick={() => {
            mediaContext?.stop();
            setStatus('idle');
            setDate(Date.now());
          }}>
            <Stop className='icon' />
          </button>
        )}

        {/* {status === 'in_call' && (
          <button className="kt-btn" onClick={() => next()}>
            ▶▶
          </button>
        )} */}

        {mediaContext?.started && status === 'in_call' && (
          <button className="kt-btn" onClick={() => setRemoteFit((v) => (v === 'cover' ? 'contain' : 'cover'))}>
            ⛶
          </button>
        )}

        {mediaContext?.started && (
          <button className="kt-btn" onClick={() => mediaContext.setMicEnabled(!mediaContext.micEnabled)}>
            {mediaContext.micEnabled ? <Mic className="icon" /> : <MicOff className="icon" />}
          </button>
        )}

        {mediaContext?.started && (
          <div className='column'>
            {mediaContext.cameras.length > 2 && (
              <Select
                value={mediaContext.cameras.find(i => i.deviceId === mediaContext.currentCameraId) || mediaContext.cameras[0]}
                values={mediaContext.cameras}
                Item={({ item, selected, onClick }) => (
                  <a href="#" className={`block ${selected ? 'selected' : ''}`} onClick={onClick}>
                    {item.label}
                  </a>
                )}
                onChange={v => v && mediaContext.switchVideoDevice(v.deviceId)}
              >
                ...
              </Select>
            )}

            <button className="kt-btn" onClick={() => mediaContext.setCameraEnabled(!mediaContext.camEnabled)}>
              {mediaContext.camEnabled ? <Camera className="icon" /> : <CameraOff className="icon" />}
            </button>
          </div>
        )}

        {mediaContext?.started && (
          <div className='column'>
            {mediaContext.outputs.length > 2 && (
              <Select
                value={mediaContext.outputs.find(i => i.deviceId === sinkId) || mediaContext.outputs[0]}
                values={mediaContext.outputs}
                Item={({ item, selected, onClick }) => (
                  <a href="#" className={`block ${selected ? 'selected' : ''}`} onClick={onClick}>
                    {item.label}
                  </a>
                )}
                onChange={v => {
                  if (!v) return;
                  console.log(v, mediaContext.mics.find(i => i.groupId === v.groupId));
                  mediaContext.setMic(mediaContext.mics.find(i => i.groupId === v.groupId)!.deviceId);
                  applySink(v.deviceId);
                }}
              >
                ...
              </Select>
            )}

            <button className="kt-btn" onClick={() => {
              if (remoteVideoRef?.current) {
                setSilence(!remoteVideoRef.current.muted);
                remoteVideoRef.current.muted = !remoteVideoRef.current.muted;
              }
            }}>
              {!silence ? <Sound className="icon" /> : <SoundOff className="icon" />}
            </button>
          </div>
        )}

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

const Select = <T, >({ value, values, Item, onChange, children }: PropsWithChildren<{ value?: T | null, values: T[], Item: FC<{ item: T, selected?: boolean; onClick?: () => void }>, onChange: (val?: T | null) => void }>) => {
  const [opened, setOpened] = useState(false);

  return (
    <div>
      <ClickAwayListener onClickAway={() => setOpened(false)} className={`popup ${opened ? 'visible' : ''}`}>
        {values.map((d, i) => (
          <Item key={i} item={d} selected={d === value} onClick={() => { setOpened(false); onChange(d); }} />
        ))}
      </ClickAwayListener>

      <button
        className="selectButton"
        onClick={() => setOpened(bool => !bool)}
      >
        {children}
      </button>
    </div>
  );
}

const ClickAwayListener = ({ onClickAway, children, ...props }: PropsWithChildren<HTMLAttributes<HTMLDivElement> & { onClickAway: () => void }>) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onClickAway();
      }
    }

    document.addEventListener('mousedown', handleClick);

    return () => {
      document.removeEventListener('mousedown', handleClick);
    };
  }, [onClickAway]);

  return <div ref={ref} {...props}>{children}</div>;
}
