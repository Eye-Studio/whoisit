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
type CurrentUserAccount = {
  id: string;
  provider: string;
  providerUserId: string;
  email?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  createdAt: string;
  updatedAt: string;
};

type CurrentUser = {
  id: string;
  displayName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  accounts: CurrentUserAccount[];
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
  const [authLoading, setAuthLoading] = useState(true);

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
    try {
      const res = await fetch(`${BACKEND_URL}/api/user`, {
        credentials: 'include',
      });

      if (res.status === 401) {
        setAuthUser(null);
        return;
      }

      if (!res.ok) return;

      const json = await res.json();
      setAuthUser((json.user as CurrentUser | null) || null);
    } finally {
      setAuthLoading(false);
    }
  }

  async function applyAuthResult() {
    await loadCurrentUser();
    setAuthOpen(false);
  }

  async function logout() {
    const res = await fetch(`${BACKEND_URL}/api/logout`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) return;

    setAuthUser(null);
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
            className={`authTrigger ${authUser ? 'userTrigger' : ''}`}
            onClick={() => setAuthOpen(true)}
            title={authUser ? 'Профиль' : 'Войти'}
            disabled={authLoading}
          >
            {authUser ? <span className="userIcon">👤</span> : 'Войти'}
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
              <span className="authTitle">{authUser ? 'Профиль' : 'Вход'}</span>
              <button className="authClose" onClick={() => setAuthOpen(false)}>×</button>
            </div>
            {!authUser && (
              <div className="authButtons">
                {authProviders.map((provider) => (
                  <button
                    key={provider.id}
                    className={`authProvider authProvider-${provider.id}`}
                    onClick={() => startAuth(provider.id)}
                    aria-label={`Войти через ${provider.label}`}
                    title={provider.label}
                  >
                    <span className={`providerLogo providerLogo-${provider.id}`}>
                      <ProviderIcon provider={provider.id} />
                    </span>
                  </button>
                ))}
              </div>
            )}
            {authUser && (
              <>
                <pre className="authJson">{JSON.stringify(authUser, null, 2)}</pre>
                <button className="authLogout" onClick={() => void logout()}>
                  Выйти
                </button>
              </>
            )}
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

const ProviderIcon = ({ provider }: { provider: 'google' | 'vk' | 'yandex' }) => {
  if (provider === 'google') {
    return (
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <path id="google-icon-shape" d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z" />
          <clipPath id="google-icon-clip">
            <use href="#google-icon-shape" />
          </clipPath>
        </defs>
        <g transform="matrix(.727273 0 0 .727273 -.954545 -1.45455)">
          <path d="M0 37V11l17 13z" clipPath="url(#google-icon-clip)" fill="#fbbc05" />
          <path d="M0 11l17 13 7-6.1L48 14V0H0z" clipPath="url(#google-icon-clip)" fill="#ea4335" />
          <path d="M0 37l30-23 7.9 1L48 0v48H0z" clipPath="url(#google-icon-clip)" fill="#34a853" />
          <path d="M48 48L17 24l-4-3 35-10z" clipPath="url(#google-icon-clip)" fill="#4285f4" />
        </g>
      </svg>
    );
  }

  if (provider === 'vk') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m9.489.004.729-.003h3.564l.73.003.914.01.433.007.418.011.403.014.388.016.374.021.36.025.345.03.333.033c1.74.196 2.933.616 3.833 1.516.9.9 1.32 2.092 1.516 3.833l.034.333.029.346.025.36.02.373.025.588.012.41.013.644.009.915.004.98-.001 3.313-.003.73-.01.914-.007.433-.011.418-.014.403-.016.388-.021.374-.025.36-.03.345-.033.333c-.196 1.74-.616 2.933-1.516 3.833-.9.9-2.092 1.32-3.833 1.516l-.333.034-.346.029-.36.025-.373.02-.588.025-.41.012-.644.013-.915.009-.98.004-3.313-.001-.73-.003-.914-.01-.433-.007-.418-.011-.403-.014-.388-.016-.374-.021-.36-.025-.345-.03-.333-.033c-1.74-.196-2.933-.616-3.833-1.516-.9-.9-1.32-2.092-1.516-3.833l-.034-.333-.029-.346-.025-.36-.02-.373-.025-.588-.012-.41-.013-.644-.009-.915-.004-.98.001-3.313.003-.73.01-.914.007-.433.011-.418.014-.403.016-.388.021-.374.025-.36.03-.345.033-.333c.196-1.74.616-2.933 1.516-3.833.9-.9 2.092-1.32 3.833-1.516l.333-.034.346-.029.36-.025.373-.02.588-.025.41-.012.644-.013.915-.009ZM6.79 7.3H4.05c.13 6.24 3.25 9.99 8.72 9.99h.31v-3.57c2.01.2 3.53 1.67 4.14 3.57h2.84c-.78-2.84-2.83-4.41-4.11-5.01 1.28-.74 3.08-2.54 3.51-4.98h-2.58c-.56 1.98-2.22 3.78-3.8 3.95V7.3H10.5v6.92c-1.6-.4-3.62-2.34-3.71-6.92Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" fill="#F8604A" rx="20" />
      <path fill="#fff" d="M22.776 31.5h4.178v-24h-6.078c-6.112 0-9.324 3.142-9.324 7.77 0 3.695 1.762 5.87 4.904 8.115L11 31.5h4.524l6.077-9.082-2.106-1.416c-2.555-1.726-3.799-3.073-3.799-5.974 0-2.555 1.796-4.282 5.215-4.282h1.864V31.5Z" />
    </svg>
  );
};
