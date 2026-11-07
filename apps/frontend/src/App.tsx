import { FC, HTMLAttributes, PropsWithChildren, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { createPeerConnection, Role } from './webrtc';
import Fab from '@mui/material/Fab';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import StopRoundedIcon from '@mui/icons-material/StopRounded';
import CallEndRoundedIcon from '@mui/icons-material/CallEndRounded';
import SkipNextRoundedIcon from '@mui/icons-material/SkipNextRounded';
import FitScreenRoundedIcon from '@mui/icons-material/FitScreenRounded';
import MicRoundedIcon from '@mui/icons-material/MicRounded';
import MicOffRoundedIcon from '@mui/icons-material/MicOffRounded';
import VideocamRoundedIcon from '@mui/icons-material/VideocamRounded';
import VideocamOffRoundedIcon from '@mui/icons-material/VideocamOffRounded';
import VolumeUpRoundedIcon from '@mui/icons-material/VolumeUpRounded';
import VolumeOffRoundedIcon from '@mui/icons-material/VolumeOffRounded';
import { LegalPage, LegalPageKind } from './LegalPages';
import { LandingPage } from './LandingPage';

import LogoSvg from './logo.svg?react';
import { MediaContext } from './context/Media.provider';
import { Space } from './components/space';

type MatchFound = { peerId: string; role: Role; direct?: boolean };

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

const actionFabSx = {
  width: 56,
  height: 56,
  minHeight: 56,
  bgcolor: '#fff',
  color: '#333',
  opacity: 0.75,
  boxShadow: 'none',
  transition: 'transform .3s ease, opacity .3s ease, box-shadow .3s ease, filter .3s ease',
  '& .MuiSvgIcon-root': {
    fontSize: 28,
  },
  '&:hover': {
    bgcolor: '#fff',
    opacity: 1,
    transform: 'translateY(-2px) scale(1.02)',
    boxShadow: '0 10px 24px rgba(0,0,0,0.28)',
  },
  '&:active': {
    transform: 'translateY(6px) scale(.99)',
  },
  '&.Mui-disabled': {
    bgcolor: '#fff',
    color: '#333',
    opacity: 0.25,
    boxShadow: 'none',
  },
} as const;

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

const hangupFabSx = {
  ...actionFabSx,
  bgcolor: '#ff3b30',
  color: '#fff',
  opacity: 0.92,
  '&:hover': {
    bgcolor: '#ff453a',
    opacity: 1,
    transform: 'translateY(-2px) scale(1.02)',
    boxShadow: '0 10px 24px rgba(255,59,48,0.34)',
  },
};

type CurrentUser = {
  id: string;
  termsAcceptedAt?: string | null;
  shareId: string;
  displayName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  phoneLast4?: string | null;
  profileLabel?: string | null;
  phoneVerifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  accounts: CurrentUserAccount[];
};

type PublicUser = {
  id: string;
  shareId: string;
  displayName?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  phoneLast4?: string | null;
  profileLabel?: string | null;
};

type FriendshipStatus = 'self' | 'friends' | 'incoming_pending' | 'outgoing_pending' | 'blocked' | 'none';

type FriendRequest = {
  id: string;
  sender: PublicUser;
  createdAt: string;
};

type SentFriendRequest = {
  id: string;
  receiver: PublicUser;
  createdAt: string;
};

type IncomingDirectCall = {
  callId: string;
  from: PublicUser;
};

type PhoneVerificationStart = {
  token: string;
  telegramUrl?: string | null;
  phoneLast4: string;
};

type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

function pickNearestPipCorner(
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  margin = 16,
): PipCorner {
  const points: Record<PipCorner, { x: number; y: number }> = {
    'top-left': { x: margin + width / 2, y: margin + height / 2 },
    'top-right': { x: window.innerWidth - margin - width / 2, y: margin + height / 2 },
    'bottom-left': { x: margin + width / 2, y: window.innerHeight - margin - height / 2 },
    'bottom-right': { x: window.innerWidth - margin - width / 2, y: window.innerHeight - margin - height / 2 },
  };

  return (Object.entries(points) as Array<[PipCorner, { x: number; y: number }]>)
    .sort((a, b) => {
      const da = (a[1].x - centerX) ** 2 + (a[1].y - centerY) ** 2;
      const db = (b[1].x - centerX) ** 2 + (b[1].y - centerY) ** 2;
      return da - db;
    })[0][0];
}

function getPipPositionForCorner(corner: PipCorner, width: number, height: number, margin = 16) {
  const left = margin;
  const right = Math.max(margin, window.innerWidth - width - margin);
  const top = margin;
  const bottom = Math.max(margin, window.innerHeight - height - margin);

  if (corner === 'top-left') return { x: left, y: top };
  if (corner === 'top-right') return { x: right, y: top };
  if (corner === 'bottom-left') return { x: left, y: bottom };
  return { x: right, y: bottom };
}

function getLocalPipSize(el: HTMLDivElement | null) {
  const width = el?.offsetWidth || 160;
  const height = el?.offsetHeight || 120;
  return { width, height };
}

export default function App() {
  // Older server callbacks returned to /, which now belongs to the landing page.
  if (window.location.pathname === '/' && new URLSearchParams(window.location.search).get('auth') === 'success') {
    window.history.replaceState({}, '', `/web${window.location.search}`);
  }
  const path = window.location.pathname;
  if (path === '/') return <LandingPage />;
  if (path === '/admin') return <AdminPage />;
  const legalPages: Record<string, LegalPageKind> = {
    '/privacy': 'privacy', '/terms': 'terms', '/support': 'support', '/account-deletion': 'account-deletion',
  };
  if (legalPages[path]) return <LegalPage kind={legalPages[path]} />;
  return <MainApp rouletteEnabled={path === '/roulette'} />;
}

function MainApp({ rouletteEnabled }: { rouletteEnabled: boolean }) {
  const mediaContext = useContext(MediaContext);

  const [status, setStatus] = useState<'idle' | 'waiting' | 'in_call'>('idle');
  const [callMode, setCallMode] = useState<'roulette' | 'direct'>('roulette');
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

  const autoMatchRef = useRef(rouletteEnabled);
  const joiningRef = useRef(false);
  const reconnectAndJoinRef = useRef(false);

  async function safeJoin() {
    if (!rouletteEnabled) return;
    if (!socketRef.current) return;
    if (joiningRef.current) return;
    joiningRef.current = true;
    autoMatchRef.current = true;
    setCallMode('roulette');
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

  function cleanupPeer(nextStatus: 'idle' | 'waiting' = 'waiting') {
    try {
      pcRef.current?.close();
    } catch {}

    pcRef.current = null;

    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    
    peerIdRef.current = '';
    setPeerId('');
    setStatus(nextStatus);
  }

  function stopCurrentCall() {
    autoMatchRef.current = false;

    if (peerIdRef.current) {
      socketRef.current?.emit('signal', {
        to: peerIdRef.current,
        payload: { type: 'hangup' },
      });
    }

    if (outgoingCallId) {
      socketRef.current?.emit('direct:cancel', { callId: outgoingCallId });
    }

    cleanupPeer('idle');
    mediaContext?.stop();
    setOutgoingCallId(null);
    setOutgoingCallFriend(null);
    setIncomingCall(null);
    setStatus('idle');
    setCallMode('roulette');
    setDate(Date.now());
  }

  const [remoteMuted, setRemoteMuted] = useState(false);
  const remoteMutedRef = useRef(false);

  const syncRemoteMutedState = useCallback((muted: boolean) => {
    remoteMutedRef.current = muted;
    setRemoteMuted(muted);

    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = muted;
    }
  }, []);

  const playRemoteVideo = useCallback(async (video: HTMLVideoElement) => {
    video.muted = remoteMutedRef.current;

    try {
      await video.play();
    } catch {
      // If autoplay blocks audible playback, start muted and immediately restore the user's choice.
      if (!remoteMutedRef.current) {
        video.muted = true;
        await video.play().catch(() => {});
        video.muted = false;
      }
    } finally {
      syncRemoteMutedState(video.muted);
    }
  }, [syncRemoteMutedState]);

  async function createPC() {
    const s = socketRef.current;
    if (!s) throw new Error('socket not ready');

    const pc = createPeerConnection((remoteStream) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        void playRemoteVideo(remoteVideoRef.current);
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

  async function handleMatch({ peerId, role, direct }: MatchFound) {
    // console.log('match:found', peerId, role);
    setPeerId(peerId);
    setRole(role);
    setStatus('in_call');
    setCallMode(direct ? 'direct' : 'roulette');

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
      if (callMode === 'roulette' && autoMatchRef.current) {
        cleanupPeer('waiting');
      } else {
        cleanupPeer('idle');
        mediaContext?.stop();
        setCallMode('roulette');
      }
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
    reconnectAndJoinRef.current = true;
    autoMatchRef.current = false;
    cleanupPeer('waiting');
    setSocketId('');
    setDate(Date.now());
  }

  const [date, setDate] = useState(Date.now());

  // ✅ Создаём socket ТОЛЬКО в useEffect
  useEffect(() => {
    const s = io(BACKEND_URL, {
      autoConnect: true,
      withCredentials: true,
      // transports: ['websocket'],
      reconnection: true,
    });

    socketRef.current = s;

    s.on('connect', () => {
      setSocketReady(true);
      // console.log('[socket] connected', s.id);

      if (rouletteEnabled && reconnectAndJoinRef.current) {
        reconnectAndJoinRef.current = false;
        autoMatchRef.current = true;
        void safeJoin();
      }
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
      if (rouletteEnabled && autoMatchRef.current) {
        cleanupPeer('waiting');
        safeJoin();
      } else {
        cleanupPeer('idle');
        mediaContext?.stop();
        setCallMode('roulette');
      }
    });
    s.on('peer:reconnected', (data: { oldPeerId: string; peerId: string }) => {
      if (peerIdRef.current !== data.oldPeerId) return;
      peerIdRef.current = data.peerId;
      setPeerId(data.peerId);
    });
    s.on('direct:incoming', (data: IncomingDirectCall) => {
      setIncomingCall(data);
    });
    s.on('direct:cancelled', (data: { callId: string }) => {
      setIncomingCall((call) => (call?.callId === data.callId ? null : call));
      setOutgoingCallId((callId) => (callId === data.callId ? null : callId));
      setOutgoingCallFriend(null);
      cleanupPeer('idle');
      mediaContext?.stop();
      setCallMode('roulette');
    });
    s.on('direct:outgoing', (data: { callId: string }) => {
      setOutgoingCallId(data.callId);
      setStatus('waiting');
    });
    s.on('direct:accepted', (data: { callId: string }) => {
      setOutgoingCallId((callId) => (callId === data.callId ? null : callId));
      setOutgoingCallFriend(null);
    });
    s.on('direct:declined', (data: { callId: string }) => {
      setOutgoingCallId((callId) => (callId === data.callId ? null : callId));
      setOutgoingCallFriend(null);
      cleanupPeer('idle');
      mediaContext?.stop();
      setStatus('idle');
      setCallMode('roulette');
      setAuthError('Друг отклонил звонок');
    });
    s.on('direct:unavailable', () => {
      setOutgoingCallId(null);
      setOutgoingCallFriend(null);
      cleanupPeer('idle');
      mediaContext?.stop();
      setStatus('idle');
      setCallMode('roulette');
      setAuthError('Друг сейчас недоступен для звонка');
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
  const [authOpen, setAuthOpen] = useState(() => new URLSearchParams(window.location.search).get('login') === '1');
  const [authUser, setAuthUser] = useState<CurrentUser | null>(null);
  const [personalDataConsent, setPersonalDataConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [adultConfirmation, setAdultConfirmation] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [consentError, setConsentError] = useState('');
  useEffect(() => {
    setPersonalDataConsent(false); setMarketingConsent(false); setAdultConfirmation(false); setConsentError('');
  }, [authUser?.id]);

  async function saveRegistrationConsent() {
    if (!personalDataConsent || !adultConfirmation || consentSaving) return;
    setConsentSaving(true); setConsentError('');
    try {
      const response = await fetch(`${BACKEND_URL}/api/user/registration-consent`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: '2026-11-06', personalData: true, adult: true, marketing: marketingConsent }),
      });
      if (!response.ok) throw new Error('Consent was not saved');
      await loadCurrentUser();
    } catch { setConsentError('Не удалось сохранить согласия. Попробуйте ещё раз.'); }
    finally { setConsentSaving(false); }
  }
  const [authLoading, setAuthLoading] = useState(true);
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneToken, setPhoneToken] = useState<string | null>(null);
  const [phoneHint, setPhoneHint] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [friends, setFriends] = useState<PublicUser[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [sentFriendRequests, setSentFriendRequests] = useState<SentFriendRequest[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([]);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [incomingCall, setIncomingCall] = useState<IncomingDirectCall | null>(null);
  const [outgoingCallId, setOutgoingCallId] = useState<string | null>(null);
  const [outgoingCallFriend, setOutgoingCallFriend] = useState<PublicUser | null>(null);
  const spaceMood: 'idle' | 'incoming' | 'outgoing' = incomingCall ? 'incoming' : outgoingCallId && status === 'waiting' ? 'outgoing' : 'idle';
  const [profileOverlayOpen, setProfileOverlayOpen] = useState(false);
  const [viewedProfile, setViewedProfile] = useState<PublicUser | null>(null);
  const [viewedProfileStatus, setViewedProfileStatus] = useState<FriendshipStatus>('none');
  const [profileLoading, setProfileLoading] = useState(false);
  const profileShareId = window.location.pathname.match(/^\/u\/([^/]+)/)?.[1] || null;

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

  const [pipBusy, setPipBusy] = useState(false);

  async function enterPictureInPictureWithFallback(video: HTMLVideoElement) {
    const pipVideo = video as HTMLVideoElement & {
      disablePictureInPicture?: boolean;
      autoPictureInPicture?: boolean;
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: 'inline' | 'picture-in-picture' | 'fullscreen') => void;
    };

    pipVideo.disablePictureInPicture = false;
    pipVideo.autoPictureInPicture = true;

    const isWebkitPiP =
      typeof pipVideo.webkitSupportsPresentationMode === 'function' &&
      pipVideo.webkitSupportsPresentationMode('picture-in-picture') &&
      typeof pipVideo.webkitSetPresentationMode === 'function';

    if (isWebkitPiP && pipVideo.webkitSetPresentationMode) {
      pipVideo.webkitSetPresentationMode('picture-in-picture');
      return;
    }

    if (typeof video.requestPictureInPicture !== 'function') return;
    if ('pictureInPictureEnabled' in document && !document.pictureInPictureEnabled) return;
    if (document.pictureInPictureElement === video) return;

    // Chrome may reject PiP if element is not in playing state yet.
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await new Promise<void>((resolve) => {
        const onReady = () => resolve();
        video.addEventListener('loadeddata', onReady, { once: true });
        setTimeout(resolve, 1000);
      });
    }
    await video.play().catch(() => {});
    await video.requestPictureInPicture();
  }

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

  useEffect(() => {
    let pipRetryTimer: number | null = null;

    async function enterPictureInPicture(video: HTMLVideoElement) {
      await enterPictureInPictureWithFallback(video);
    }

    async function exitPictureInPicture(video: HTMLVideoElement) {
      const pipVideo = video as HTMLVideoElement & {
        webkitSetPresentationMode?: (mode: 'inline' | 'picture-in-picture' | 'fullscreen') => void;
      };

      if (typeof pipVideo.webkitSetPresentationMode === 'function') {
        pipVideo.webkitSetPresentationMode('inline');
      }

      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
    }

    const clearPipRetry = () => {
      if (pipRetryTimer !== null) {
        window.clearInterval(pipRetryTimer);
        pipRetryTimer = null;
      }
    };

    const hasLiveRemoteVideo = (video: HTMLVideoElement) =>
      video.srcObject instanceof MediaStream &&
      video.srcObject.getVideoTracks().some((track) => track.readyState === 'live');

    const tryEnterPip = () => {
      const remoteVideo = remoteVideoRef.current;
      if (!remoteVideo || !hasLiveRemoteVideo(remoteVideo)) return;
      void enterPictureInPicture(remoteVideo).catch(() => {});
    };

    const onVisibilityChange = () => {
      const remoteVideo = remoteVideoRef.current;
      if (!remoteVideo) return;

      if (status === 'in_call' && document.visibilityState === 'hidden') {
        tryEnterPip();
        clearPipRetry();
        // Browsers differ on when PiP request becomes accepted after tab hide;
        // keep retrying while hidden until one attempt succeeds.
        pipRetryTimer = window.setInterval(tryEnterPip, 1500);
        return;
      }

      clearPipRetry();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    onVisibilityChange();

    return () => {
      clearPipRetry();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [status]);

  useEffect(() => {
    const remoteVideo = remoteVideoRef.current as (HTMLVideoElement & {
      disablePictureInPicture?: boolean;
      autoPictureInPicture?: boolean;
    }) | null;
    if (!remoteVideo) return;

    remoteVideo.muted = remoteMutedRef.current;
    remoteVideo.disablePictureInPicture = false;
    remoteVideo.autoPictureInPicture = true;

    const syncFromElement = () => syncRemoteMutedState(remoteVideo.muted);
    remoteVideo.addEventListener('volumechange', syncFromElement);

    return () => {
      remoteVideo.removeEventListener('volumechange', syncFromElement);
    };
  }, []);

  const [showSelfVideo, setShowSelfVideo] = useState(true);
  const localPipRef = useRef<HTMLDivElement | null>(null);
  const [localPipCorner, setLocalPipCorner] = useState<PipCorner>('bottom-right');
  const [localPipPosition, setLocalPipPosition] = useState(() => getPipPositionForCorner('bottom-right', 160, 120));
  const [localPipDragging, setLocalPipDragging] = useState(false);
  const localPipDragStartRef = useRef<{ pointerX: number; pointerY: number; pipX: number; pipY: number } | null>(null);
  const localPipMotionSamplesRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const localPipFlingThresholdPxPerMs = 0.9;
  const localPipFlingProjectionMs = 180;
  const authProviderCatalog = [
    { id: 'apple', label: 'Apple' },
    { id: 'yandex', label: 'Yandex' },
    { id: 'google', label: 'Google' },
    { id: 'vk', label: 'VK' },
  ] as const;
  const [visibleAuthProviderIds, setVisibleAuthProviderIds] = useState<string[]>(['yandex', 'vk']);
  const authProviders = authProviderCatalog.filter((provider) => visibleAuthProviderIds.includes(provider.id));
  const linkedProviderIds = new Set(authUser?.accounts?.map((account) => account.provider) || []);
  const availableAuthProviders = authUser
    ? authProviders.filter((provider) => !linkedProviderIds.has(provider.id))
    : authProviders;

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

  async function loadCurrentUserWithRetry() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await loadCurrentUser();
      if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 350));
    }
  }

  async function applyAuthResult() {
    await loadCurrentUserWithRetry();
    await loadSocialData();
    if (profileShareId) await loadSharedProfile(profileShareId);
    setAuthOpen(false);
  }

  async function logout() {
    const res = await fetch(`${BACKEND_URL}/api/logout`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!res.ok) return;

    setAuthUser(null);
    setFriends([]);
    setFriendRequests([]);
    setSentFriendRequests([]);
    setAuthOpen(false);
    setProfileOverlayOpen(false);
    setViewedProfile(null);
    window.history.replaceState({}, '', '/');
  }

  async function deleteAccount() {
    const confirmed = window.confirm(
      'Удалить аккаунт Кто Там? Профиль, друзья, заявки, история вызовов и привязанные способы входа будут удалены без восстановления.',
    );
    if (!confirmed) return;

    const res = await fetch(`${BACKEND_URL}/api/user`, {
      method: 'DELETE',
      credentials: 'include',
    });

    if (!res.ok) {
      setAuthError('Не удалось удалить аккаунт');
      return;
    }

    setAuthUser(null);
    setFriends([]);
    setFriendRequests([]);
    setSentFriendRequests([]);
    setAuthOpen(false);
    setProfileOverlayOpen(false);
    setViewedProfile(null);
    setAuthError(null);
    window.history.replaceState({}, '', '/');
  }

  function openAuthFromProfile() {
    setProfileOverlayOpen(false);
    setAuthOpen(true);
  }

  function closeProfileOverlay() {
    setProfileOverlayOpen(false);
    setViewedProfile(null);
    setViewedProfileStatus('none');
    window.history.replaceState({}, '', '/');
  }

  async function loadSocialData() {
    const [friendsRes, requestsRes, blockedRes] = await Promise.all([
      fetch(`${BACKEND_URL}/api/friends`, { credentials: 'include' }),
      fetch(`${BACKEND_URL}/api/friend-requests`, { credentials: 'include' }),
      fetch(`${BACKEND_URL}/api/blocked-users`, { credentials: 'include' }),
    ]);

    if (friendsRes.ok) {
      const json = await friendsRes.json();
      setFriends(json.friends || []);
    }

    if (requestsRes.ok) {
      const json = await requestsRes.json();
      setFriendRequests(json.requests || []);
      setSentFriendRequests(json.sentRequests || []);
    }
    if (blockedRes.ok) setBlockedUsers((await blockedRes.json()).blockedUsers || []);
  }

  async function loadSharedProfile(shareId: string) {
    setProfileOverlayOpen(true);
    setProfileLoading(true);
    setAuthError(null);

    try {
      const res = await fetch(`${BACKEND_URL}/api/profiles/${encodeURIComponent(shareId)}`, {
        credentials: 'include',
      });

      if (res.status === 401) {
        setViewedProfile(null);
        return;
      }

      if (!res.ok) {
        setAuthError('Не удалось открыть профиль');
        return;
      }

      const json = await res.json();
      setViewedProfile(json.profile);
      setViewedProfileStatus(json.friendshipStatus);
    } finally {
      setProfileLoading(false);
    }
  }

  async function sendFriendRequest() {
    if (!viewedProfile) return;
    await sendFriendRequestTo(viewedProfile);
  }

  async function sendFriendRequestTo(user: PublicUser) {
    const res = await fetch(`${BACKEND_URL}/api/profiles/${encodeURIComponent(user.shareId)}/friend-request`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      setAuthError('Не удалось отправить заявку');
      return;
    }
    const json = await res.json();
    const nextStatus = json.friendshipStatus || 'outgoing_pending';
    if (viewedProfile?.id === user.id) setViewedProfileStatus(nextStatus);
    await loadSocialData();
  }

  async function resolveFriendRequest(id: string, action: 'approve' | 'reject') {
    if (action === 'reject') {
      const request = friendRequests.find((item) => item.id === id);
      const name = request ? getUserName(request.sender) : 'этого пользователя';
      if (!window.confirm(`Отклонить заявку от ${name}?`)) return;
    }
    const res = await fetch(`${BACKEND_URL}/api/friend-requests/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return;
    await loadSocialData();
  }

  async function cancelFriendRequest(id: string) {
    const request = sentFriendRequests.find((item) => item.id === id);
    const name = request ? getUserName(request.receiver) : 'этого пользователя';
    if (!window.confirm(`Отозвать заявку для ${name}?`)) return;
    const res = await fetch(`${BACKEND_URL}/api/friend-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', credentials: 'include' });
    if (res.ok) await loadSocialData();
  }

  async function blockViewedProfile() {
    if (!viewedProfile || !window.confirm(`Заблокировать ${getUserName(viewedProfile)}?`)) return;
    const res = await fetch(`${BACKEND_URL}/api/profiles/${encodeURIComponent(viewedProfile.shareId)}/block`, { method: 'POST', credentials: 'include' });
    if (res.ok) { setViewedProfileStatus('blocked'); await loadSocialData(); }
  }

  async function unblockUser(user: PublicUser) {
    const res = await fetch(`${BACKEND_URL}/api/blocked-users/${encodeURIComponent(user.id)}/unblock`, { method: 'POST', credentials: 'include' });
    if (res.ok) await loadSocialData();
  }

  async function removeFriend(user: PublicUser) {
    if (!window.confirm(`Удалить ${getUserName(user)} из друзей?`)) return;
    const res = await fetch(`${BACKEND_URL}/api/friends/${encodeURIComponent(user.id)}/remove`, { method: 'POST', credentials: 'include' });
    if (res.ok) {
      if (viewedProfile?.id === user.id) setViewedProfileStatus('none');
      await loadSocialData();
    }
  }

  async function reportViewedProfile() {
    if (!viewedProfile) return;
    const reason = window.prompt('Причина жалобы');
    if (!reason?.trim()) return;
    const details = window.prompt('Подробности (необязательно)') || '';
    const res = await fetch(`${BACKEND_URL}/api/profiles/${encodeURIComponent(viewedProfile.shareId)}/report`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, details }),
    });
    if (res.ok) window.alert('Жалоба отправлена');
  }

  async function callFriend(friend: PublicUser) {
    if (!authUser?.termsAcceptedAt) return;
    const socket = socketRef.current;
    if (!socket || !socketReady) {
      setAuthError('Соединение еще не готово');
      return;
    }

    autoMatchRef.current = false;
    setCallMode('direct');
    setOutgoingCallFriend(friend);
    setFriendsOpen(false);
    setAuthError(null);
    await ensureLocalMedia();
    socket.emit('direct:call', { friendId: friend.id });
  }

  async function acceptIncomingCall() {
    if (!authUser?.termsAcceptedAt) return;
    const socket = socketRef.current;
    if (!socket || !incomingCall) return;
    autoMatchRef.current = false;
    setCallMode('direct');
    await ensureLocalMedia();
    socket.emit('direct:accept', { callId: incomingCall.callId });
    setIncomingCall(null);
  }

  function declineIncomingCall() {
    const socket = socketRef.current;
    if (!socket || !incomingCall) return;
    socket.emit('direct:decline', { callId: incomingCall.callId });
    setIncomingCall(null);
  }

  async function startPhoneVerification() {
    const phoneNumber = phoneInput.trim();
    if (!phoneNumber) {
      setAuthError('Введи номер телефона');
      return;
    }

    setAuthError(null);
    setPhoneHint(null);

    const res = await fetch(`${BACKEND_URL}/api/phone-verification/start`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber }),
    });

    if (!res.ok) {
      setAuthError('Не удалось начать вход по телефону');
      return;
    }

    const json = (await res.json()) as PhoneVerificationStart;
    setPhoneToken(json.token);
    setPhoneHint(`Жду контакт в Telegram. После подтверждения бот пришлет ссылку на профиль. Номер заканчивается на ${json.phoneLast4}.`);
    if (json.telegramUrl) window.open(json.telegramUrl, '_blank', 'noopener,noreferrer');
  }

  async function checkPhoneVerification(token = phoneToken) {
    if (!token) return;

    const res = await fetch(`${BACKEND_URL}/api/phone-verification/${encodeURIComponent(token)}`, {
      credentials: 'include',
    });

    if (!res.ok) {
      setAuthError('Не удалось проверить телефон');
      return;
    }

    const status = await res.json();
    if (status.status === 'VERIFIED') {
      const sessionRes = await fetch(`${BACKEND_URL}/api/phone-verification/session`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });

      if (!sessionRes.ok) {
        setAuthError('Не удалось создать сессию');
        return;
      }

      setPhoneToken(null);
      setPhoneInput('');
      setPhoneHint('Вход выполнен');
      await applyAuthResult();
      return;
    }

    if (status.status === 'EXPIRED') {
      setPhoneToken(null);
      setPhoneHint('Код истек, запусти вход заново');
      return;
    }

    setPhoneHint(`Жду контакт в Telegram. После подтверждения бот пришлет ссылку на профиль. Номер заканчивается на ${status.phoneLast4}.`);
  }

  async function copyShareLink() {
    if (!authUser?.shareId) return;
    const url = `${window.location.origin}/u/${authUser.shareId}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setPhoneHint('Ссылка на профиль скопирована');
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('login') === '1') {
      params.delete('login');
      window.history.replaceState({}, '', `${window.location.pathname}${params.size ? `?${params}` : ''}${window.location.hash}`);
    }
    if (params.get('auth') === 'error') {
      setAuthOpen(true);
      setAuthError('Вход не завершён. Попробуйте ещё раз.');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }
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
    void fetch(`${BACKEND_URL}/api/auth-providers`, { credentials: 'include' })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('auth providers unavailable')))
      .then((payload: { providers?: string[] }) => {
        if (Array.isArray(payload.providers)) setVisibleAuthProviderIds(payload.providers);
      })
      .catch(() => setVisibleAuthProviderIds(['yandex', 'vk']));
  }, []);

  useEffect(() => {
    if (!authUser) return;
    void loadSocialData();
  }, [authUser?.id]);

  useEffect(() => {
    if (!profileShareId) return;
    void loadSharedProfile(profileShareId);
  }, [profileShareId, authUser?.id]);

  useEffect(() => {
    if (!phoneToken) return;
    const timer = window.setInterval(() => {
      void checkPhoneVerification(phoneToken);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [phoneToken]);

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
    // Same-tab OAuth also works when browser popup blocking or a provider's
    // Cross-Origin-Opener-Policy severs the callback window's opener.
    window.location.assign(`${BACKEND_URL}/auth/${provider}`);
  }

  function onLocalPipPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    // Touch events may report non-mouse button values in some browsers.
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    localPipDragStartRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      pipX: localPipPosition.x,
      pipY: localPipPosition.y,
    };
    localPipMotionSamplesRef.current = [{ x: event.clientX, y: event.clientY, t: performance.now() }];
    setLocalPipDragging(true);
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function onLocalPipPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!localPipDragging) return;
    const start = localPipDragStartRef.current;
    if (!start) return;
    const { width, height } = getLocalPipSize(localPipRef.current);
    const nextX = start.pipX + (event.clientX - start.pointerX);
    const nextY = start.pipY + (event.clientY - start.pointerY);
    const minX = 16;
    const minY = 16;
    const maxX = window.innerWidth - width - 16;
    const maxY = window.innerHeight - height - 16;
    setLocalPipPosition({
      x: Math.min(Math.max(nextX, minX), maxX),
      y: Math.min(Math.max(nextY, minY), maxY),
    });
    const now = performance.now();
    localPipMotionSamplesRef.current.push({ x: event.clientX, y: event.clientY, t: now });
    localPipMotionSamplesRef.current = localPipMotionSamplesRef.current
      .filter((sample) => now - sample.t <= 180)
      .slice(-8);
  }

  function onLocalPipPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (!localPipDragging) return;
    const rect = localPipRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect();
    const { width, height } = getLocalPipSize(localPipRef.current);
    const now = performance.now();
    localPipMotionSamplesRef.current.push({ x: event.clientX, y: event.clientY, t: now });
    localPipMotionSamplesRef.current = localPipMotionSamplesRef.current
      .filter((sample) => now - sample.t <= 220)
      .slice(-8);
    const samples = localPipMotionSamplesRef.current;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = Math.max(1, last.t - first.t);
    const velocityX = (last.x - first.x) / dt;
    const velocityY = (last.y - first.y) / dt;
    const speed = Math.hypot(velocityX, velocityY);
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const projectedCenterX =
      speed >= localPipFlingThresholdPxPerMs ? centerX + velocityX * localPipFlingProjectionMs : centerX;
    const projectedCenterY =
      speed >= localPipFlingThresholdPxPerMs ? centerY + velocityY * localPipFlingProjectionMs : centerY;
    const corner = pickNearestPipCorner(
      projectedCenterX,
      projectedCenterY,
      width,
      height,
    );
    setLocalPipCorner(corner);
    setLocalPipPosition(getPipPositionForCorner(corner, width, height));
    localPipDragStartRef.current = null;
    localPipMotionSamplesRef.current = [];
    setLocalPipDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onLocalPipPointerCancel(event: React.PointerEvent<HTMLDivElement>) {
    const rect = localPipRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect();
    const { width, height } = getLocalPipSize(localPipRef.current);
    const corner = pickNearestPipCorner(rect.left + rect.width / 2, rect.top + rect.height / 2, width, height);
    setLocalPipCorner(corner);
    setLocalPipPosition(getPipPositionForCorner(corner, width, height));
    localPipDragStartRef.current = null;
    localPipMotionSamplesRef.current = [];
    setLocalPipDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const alignLocalPipToCorner = useCallback(
    (corner: PipCorner) => {
      const { width, height } = getLocalPipSize(localPipRef.current);
      setLocalPipPosition(getPipPositionForCorner(corner, width, height));
    },
    [],
  );

  useLayoutEffect(() => {
    if (!mediaContext?.started || !showSelfVideo) return;
    alignLocalPipToCorner(localPipCorner);
  }, [alignLocalPipToCorner, localPipCorner, mediaContext?.portrait, mediaContext?.started, showSelfVideo]);

  useEffect(() => {
    if (!mediaContext?.started || !showSelfVideo) return;
    const onResize = () => alignLocalPipToCorner(localPipCorner);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [alignLocalPipToCorner, localPipCorner, mediaContext?.started, showSelfVideo]);

  return (
    <div className="stage" onClick={() => showControls(val => !val)}>
      {authUser && !authUser.termsAcceptedAt && (
        <div className="registrationConsentOverlay" onClick={event => event.stopPropagation()}>
          <section className="registrationConsentCard" role="dialog" aria-modal="true" aria-labelledby="registration-consent-title">
            <h2 id="registration-consent-title">Правила Кто Там · 18+</h2>
            <label><input type="checkbox" checked={personalDataConsent} disabled={consentSaving} onChange={event => setPersonalDataConsent(event.target.checked)} />Соглашаюсь на обработку персональных данных</label>
            <a href="/privacy" target="_blank" rel="noopener noreferrer">Политика конфиденциальности</a>
            <label><input type="checkbox" checked={marketingConsent} disabled={consentSaving} onChange={event => setMarketingConsent(event.target.checked)} />Соглашаюсь на маркетинговые коммуникации</label>
            <p>Необязательно. Отказ не ограничивает использование приложения.</p>
            <label><input type="checkbox" checked={adultConfirmation} disabled={consentSaving} onChange={event => setAdultConfirmation(event.target.checked)} />Мне исполнилось 18 лет</label>
            <p>Нажимая «Принять и продолжить», вы принимаете условия <a href="/terms" target="_blank" rel="noopener noreferrer">пользовательского соглашения</a>.</p>
            <button disabled={consentSaving || !personalDataConsent || !adultConfirmation} onClick={() => void saveRegistrationConsent()}>Принять и продолжить</button>
            {consentError && <p role="alert">{consentError}</p>}
            <button disabled={consentSaving} onClick={() => void logout()}>Выйти</button>
          </section>
        </div>
      )}
      <Space mood={spaceMood} />
      <video ref={remoteVideoRef} className={`remoteVideo ${remoteFit} ${dotClass === 'dotInCall' ? 'visible' : ''}`} autoPlay playsInline />
      
      <div
        ref={localPipRef}
        className={`localPip ${localPipDragging ? 'dragging' : ''} ${mediaContext?.portrait ? 'portrait' : ''} ${mediaContext?.started && showSelfVideo ? 'visible' : ''}`}
        style={
          {
            left: `${localPipPosition.x}px`,
            top: `${localPipPosition.y}px`,
            '--local-video-aspect': mediaContext?.videoAspectRatio || 16 / 9,
          } as React.CSSProperties
        }
        onClick={(event) => event.stopPropagation()}
        onPointerDown={onLocalPipPointerDown}
        onPointerMove={onLocalPipPointerMove}
        onPointerUp={onLocalPipPointerUp}
        onPointerCancel={onLocalPipPointerCancel}
      >
        <video ref={mediaContext?.myVideoRef} autoPlay playsInline muted draggable={false} />
      </div>

      <nav className="appLegalLinks" onClick={(event) => event.stopPropagation()}>
        <a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/support">Поддержка</a>
      </nav>

      {!rouletteEnabled && !authLoading && !authUser && status === 'idle' && !incomingCall && !outgoingCallId && (
        <button
          className="bottomLoginTrigger"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setAuthOpen(true);
          }}
        >
          <span aria-hidden="true">↗</span>
          Войти
        </button>
      )}

      <div className={`topBar`}>
        {/* <div className="badges">
          <span className="badge">socket: {socketId || '...'}</span>
          {peerId && <span className="badge">peer: {peerId}</span>}
          {peerId && <span className="badge">role: {role}</span>}
          {!socketReady && <span className="badge">connecting…</span>}
        </div> */}
        {rouletteEnabled ? (
          <LogoSvg className={`logo rouletteLogo ${controls ? 'visible' : ''} ${dotClass !== 'dotInCall' ? 'full' : ''}`} />
        ) : (
          <img
            className={`logo whoisitLogo ${controls ? 'visible' : ''} ${dotClass !== 'dotInCall' ? 'full' : ''}`}
            src="/landing/logo-kto-tam.png"
            alt="Кто Там"
          />
        )}

        <div className="topActions">
          <button
            className={`authTrigger ${authUser ? 'userTrigger' : ''}`}
            onClick={() => setAuthOpen(true)}
            title={authUser ? 'Профиль' : 'Войти'}
            disabled={authLoading}
          >
            {authUser ? <span className="userIcon">👤</span> : 'Войти'}
          </button>
          {authUser && (
            <button
              className="friendsTrigger"
              onClick={() => {
                setFriendsOpen(true);
                void loadSocialData();
              }}
              title="Друзья"
            >
              <span>👥</span>
              {friendRequests.length > 0 && <b>{Math.min(friendRequests.length, 9)}</b>}
            </button>
          )}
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
              <div className="authContent">
                <div className="authButtons">
                  {availableAuthProviders.map((provider) => (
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

                <div className="phoneAuth">
                  <label className="phoneLabel" htmlFor="phone-login">Телефон</label>
                  <div className="phoneRow">
                    <input
                      id="phone-login"
                      className="phoneInput"
                      value={phoneInput}
                      onChange={(event) => setPhoneInput(event.target.value)}
                      placeholder="+7 999 123-45-67"
                      inputMode="tel"
                    />
                    <button className="phoneSubmit" onClick={() => void startPhoneVerification()} title="Telegram">
                      ➤
                    </button>
                  </div>
                  {phoneToken && (
                    <button className="phoneCheck" onClick={() => void checkPhoneVerification()}>
                      Проверить статус
                    </button>
                  )}
                  {phoneHint && <div className="authHint">{phoneHint}</div>}
                  {authError && <div className="authError">{authError}</div>}
                </div>
              </div>
            )}
            {authUser && (
              <div className="profilePanel">
                <div className="profileHero">
                  <UserAvatar user={authUser} className="profileAvatar" />
                  <div>
                    <div className="profileName">{getUserName(authUser)}</div>
                    <div className="profileMeta">{getUserMeta(authUser)}</div>
                  </div>
                </div>

                <div className="shareBox">
                  <span>{`${window.location.origin}/u/${authUser.shareId}`}</span>
                  <button onClick={() => void copyShareLink()}>Скопировать</button>
                </div>

                {phoneHint && <div className="authHint">{phoneHint}</div>}

                <div className="socialSection">
                  <div className="socialTitle">Привязать вход</div>
                  {availableAuthProviders.length > 0 ? (
                    <div className="authButtons compact">
                      {availableAuthProviders.map((provider) => (
                        <button
                          key={provider.id}
                          className={`authProvider authProvider-${provider.id}`}
                          onClick={() => startAuth(provider.id)}
                          aria-label={`Привязать ${provider.label}`}
                          title={provider.label}
                        >
                          <span className={`providerLogo providerLogo-${provider.id}`}>
                            <ProviderIcon provider={provider.id} />
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="emptyText">Все способы входа уже привязаны</div>
                  )}
                </div>

                {(friendRequests.length > 0 || sentFriendRequests.length > 0) && (
                  <div className="socialSection">
                    {friendRequests.length > 0 && (
                      <>
                        <div className="socialTitle">Заявки</div>
                        {friendRequests.map((request) => (
                          <div className="personRow" key={request.id}>
                            <UserAvatar user={request.sender} />
                            <div className="personInfo">
                              <div>{getUserName(request.sender)}</div>
                              <span>{getUserMeta(request.sender)}</span>
                            </div>
                            <button className="miniAction" onClick={() => void resolveFriendRequest(request.id, 'approve')}>✓</button>
                            <button className="miniAction muted" onClick={() => void resolveFriendRequest(request.id, 'reject')}>×</button>
                          </div>
                        ))}
                      </>
                    )}
                    {sentFriendRequests.length > 0 && (
                      <>
                        <div className={friendRequests.length > 0 ? 'socialSubtitle' : 'socialTitle'}>Отправленные</div>
                        {sentFriendRequests.map((request) => (
                          <div className="personRow" key={request.id}>
                            <UserAvatar user={request.receiver} />
                            <div className="personInfo">
                              <div>{getUserName(request.receiver)}</div>
                              <span>Ждем подтверждения</span>
                            </div>
                            <button className="miniAction muted" onClick={() => void cancelFriendRequest(request.id)} title="Отозвать заявку">×</button>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                <div className="socialSection">
                  <div className="socialTitle">Друзья</div>
                  {friends.length === 0 && <div className="emptyText">Добавь первого по ссылке</div>}
                  {friends.map((friend) => (
                    <div className="personRow" key={friend.id}>
                      <UserAvatar user={friend} />
                      <div className="personInfo">
                        <div>{getUserName(friend)}</div>
                        <span>{getUserMeta(friend, 'Друг')}</span>
                      </div>
                      <button className="miniAction muted" onClick={() => void removeFriend(friend)} title="Удалить из друзей">×</button>
                    </div>
                  ))}
                </div>

                <button className="authLogout" onClick={() => void logout()}>
                  Выйти
                </button>
                <button className="authLogout dangerOutline" onClick={() => void deleteAccount()}>
                  Удалить аккаунт
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {friendsOpen && authUser && (
        <div
          className="authOverlay"
          onClick={(e) => {
            e.stopPropagation();
            setFriendsOpen(false);
          }}
        >
          <div className="authModal friendsModal" onClick={(e) => e.stopPropagation()}>
            <div className="authHeader">
              <span className="authTitle">Друзья</span>
              <button className="authClose" onClick={() => setFriendsOpen(false)}>×</button>
            </div>

            <div className="profilePanel">
              {(friendRequests.length > 0 || sentFriendRequests.length > 0) && (
                <div className="socialSection">
                  {friendRequests.length > 0 && (
                    <>
                      <div className="socialTitle">Заявки</div>
                      {friendRequests.map((request) => (
                        <div className="personRow" key={request.id}>
                          <UserAvatar user={request.sender} />
                          <div className="personInfo">
                            <div>{getUserName(request.sender)}</div>
                            <span>{getUserMeta(request.sender)}</span>
                          </div>
                          <button className="miniAction" onClick={() => void resolveFriendRequest(request.id, 'approve')}>✓</button>
                          <button className="miniAction muted" onClick={() => void resolveFriendRequest(request.id, 'reject')}>×</button>
                        </div>
                      ))}
                    </>
                  )}
                  {sentFriendRequests.length > 0 && (
                    <>
                      <div className={friendRequests.length > 0 ? 'socialSubtitle' : 'socialTitle'}>Отправленные</div>
                      {sentFriendRequests.map((request) => (
                        <div className="personRow" key={request.id}>
                          <UserAvatar user={request.receiver} />
                          <div className="personInfo">
                            <div>{getUserName(request.receiver)}</div>
                            <span>Ждем подтверждения</span>
                          </div>
                          <button className="miniAction muted" onClick={() => void cancelFriendRequest(request.id)} title="Отозвать заявку">×</button>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              <div className="socialSection">
                <div className="socialTitle">Мои друзья</div>
                {friends.length === 0 && <div className="emptyText">Друзей пока нет</div>}
                {friends.map((friend) => (
                  <div className="personRow" key={friend.id}>
                    <UserAvatar user={friend} />
                    <div className="personInfo">
                      <div>{getUserName(friend)}</div>
                      <span>{getUserMeta(friend, 'Друг')}</span>
                    </div>
                    <button className="miniAction" onClick={() => void callFriend(friend)}>☎</button>
                    <button className="miniAction muted" onClick={() => void removeFriend(friend)} title="Удалить из друзей">×</button>
                  </div>
                ))}
              </div>

              <div className="socialSection">
                <div className="socialTitle">Заблокированные</div>
                {blockedUsers.length === 0 && <div className="emptyText">Список пуст</div>}
                {blockedUsers.map((user) => (
                  <div className="personRow" key={user.id}>
                    <UserAvatar user={user} />
                    <div className="personInfo"><div>{getUserName(user)}</div><span>Заблокирован</span></div>
                    <button className="miniAction muted" onClick={() => void unblockUser(user)}>Разблокировать</button>
                  </div>
                ))}
              </div>

            </div>
          </div>
        </div>
      )}

      {profileOverlayOpen && profileShareId && (
        <div className="authOverlay profileOverlay" onClick={closeProfileOverlay}>
          <div className="authModal publicProfileModal" onClick={(e) => e.stopPropagation()}>
            <div className="authHeader">
              <span className="authTitle">Профиль</span>
              <button className="authClose" onClick={closeProfileOverlay}>×</button>
            </div>

            {profileLoading && <div className="emptyText">Загружаю...</div>}

            {!profileLoading && !authUser && (
              <div className="profilePanel">
                <div className="emptyText">Чтобы открыть контакт, нужно войти.</div>
                <button className="authLogout neutral" onClick={openAuthFromProfile}>
                  Войти
                </button>
              </div>
            )}

            {!profileLoading && authUser && viewedProfile && (
              <div className="profilePanel">
                <div className="profileHero">
                  <UserAvatar user={viewedProfile} className="profileAvatar" />
                  <div>
                    <div className="profileName">{getUserName(viewedProfile)}</div>
                    <div className="profileMeta">{getUserMeta(viewedProfile, 'Контакт Кто Там')}</div>
                  </div>
                </div>

                <button
                  className="friendCta"
                  onClick={() => void sendFriendRequest()}
                  disabled={viewedProfileStatus !== 'none' && viewedProfileStatus !== 'incoming_pending'}
                >
                  {getFriendshipActionLabel(viewedProfileStatus)}
                </button>
                <div className="profileSafetyActions">
                  {viewedProfileStatus === 'friends' && <button className="authLogout neutral" onClick={() => void removeFriend(viewedProfile)}>Удалить из друзей</button>}
                  <button className="authLogout neutral" onClick={() => void reportViewedProfile()}>Пожаловаться</button>
                  <button className="authLogout dangerOutline" onClick={() => void blockViewedProfile()}>Заблокировать</button>
                </div>
                {authError && <div className="authError">{authError}</div>}
              </div>
            )}
          </div>
        </div>
      )}

      {incomingCall && (
        <div className="directCallScreen incoming">
          <UserAvatar user={incomingCall.from} className="directCallAvatar" />
          <div className="directCallInfo">
            <b>{getUserName(incomingCall.from)}</b>
            <span>Звонит тебе</span>
          </div>
          <div className="directCallActions">
            <button className="callDecline" onClick={declineIncomingCall} title="Отклонить">×</button>
            <button className="callAccept" onClick={() => void acceptIncomingCall()} title="Принять">✓</button>
          </div>
        </div>
      )}

      {outgoingCallId && status === 'waiting' && (
        <div className="directCallScreen outgoing">
          {outgoingCallFriend && <UserAvatar user={outgoingCallFriend} className="directCallAvatar" />}
          <div className="directCallInfo">
            <b>{outgoingCallFriend ? getUserName(outgoingCallFriend) : 'Звоним'}</b>
            <span>Ждем ответа</span>
          </div>
          <div className="directCallActions">
            <button className="callDecline" onClick={stopCurrentCall} title="Отменить">×</button>
          </div>
        </div>
      )}
      

      <div
        className={`controls ${controls && !(callMode === 'direct' && status === 'waiting') ? 'visible' : ''}`}
        onClick={e => e.stopPropagation()}
      >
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

        {rouletteEnabled && status === 'idle' && !outgoingCallId && callMode === 'roulette' && (
          <Fab sx={actionFabSx} onClick={() => safeJoin()}>
            <PlayArrowRoundedIcon />
          </Fab>
        )}
        
        {rouletteEnabled && status !== 'idle' && callMode === 'roulette' && (
          <Fab sx={actionFabSx} onClick={stopCurrentCall}>
            <StopRoundedIcon />
          </Fab>
        )}

        {status === 'in_call' && callMode === 'direct' && (
          <Fab sx={hangupFabSx} onClick={stopCurrentCall} title="Завершить звонок">
            <CallEndRoundedIcon />
          </Fab>
        )}

        {rouletteEnabled && mediaContext?.started && status === 'in_call' && callMode === 'roulette' && (
          <Fab sx={actionFabSx} onClick={next} title="Next">
            <SkipNextRoundedIcon />
          </Fab>
        )}

        {mediaContext?.started && status === 'in_call' && (
          <Fab sx={actionFabSx} onClick={() => setRemoteFit((v) => (v === 'cover' ? 'contain' : 'cover'))}>
            <FitScreenRoundedIcon />
          </Fab>
        )}

        {mediaContext?.started && status === 'in_call' && (
          <Fab sx={actionFabSx} onClick={() => mediaContext.setMicEnabled(!mediaContext.micEnabled)}>
            {mediaContext.micEnabled ? <MicRoundedIcon /> : <MicOffRoundedIcon />}
          </Fab>
        )}

        {mediaContext?.started && status === 'in_call' && (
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

            <Fab sx={actionFabSx} onClick={() => mediaContext.setCameraEnabled(!mediaContext.camEnabled)}>
              {mediaContext.camEnabled ? <VideocamRoundedIcon /> : <VideocamOffRoundedIcon />}
            </Fab>
          </div>
        )}

        {mediaContext?.started && status === 'in_call' && (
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
                  // console.log(v, mediaContext.mics.find(i => i.groupId === v.groupId));
                  mediaContext.setMic(mediaContext.mics.find(i => i.groupId === v.groupId)!.deviceId);
                  applySink(v.deviceId);
                }}
              >
                ...
              </Select>
            )}

            <Fab sx={actionFabSx} onClick={() => {
              if (remoteVideoRef?.current) {
                syncRemoteMutedState(!remoteMutedRef.current);
                void remoteVideoRef.current.play().catch(() => {});
              }
            }}>
              {!remoteMuted ? <VolumeUpRoundedIcon /> : <VolumeOffRoundedIcon />}
            </Fab>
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

function getUserName(user: Pick<PublicUser, 'displayName' | 'email' | 'phoneLast4'>) {
  return user.displayName || user.email || (user.phoneLast4 ? `Пользователь •••• ${user.phoneLast4}` : 'Пользователь Кто Там');
}

function getUserMeta(
  user: Pick<PublicUser, 'email' | 'phoneLast4' | 'profileLabel'> & { accounts?: CurrentUserAccount[] },
  fallback = 'Профиль Кто Там',
) {
  if (user.email) return user.email;
  if (user.phoneLast4) return `•••• ${user.phoneLast4}`;
  if (user.profileLabel) return user.profileLabel;

  const vkAccount = user.accounts?.find((account) => account.provider === 'vk' && account.providerUserId);
  if (vkAccount) return `VK ID ${vkAccount.providerUserId}`;

  const account = user.accounts?.find((item) => item.provider);
  if (account?.provider === 'google') return 'Google';
  if (account?.provider === 'yandex') return 'Yandex';
  if (account?.provider === 'apple') return 'Apple';
  if (account?.provider === 'facebook') return 'Facebook';
  if (account?.provider === 'sber') return 'Sber ID';
  if (account?.provider) return account.provider;

  return fallback;
}

function getUserInitial(user: Pick<PublicUser, 'displayName' | 'email' | 'phoneLast4'>) {
  return getUserName(user).trim().slice(0, 1).toUpperCase();
}

function UserAvatar({
  user,
  className = 'personAvatar',
}: {
  user: Pick<PublicUser, 'displayName' | 'email' | 'phoneLast4' | 'avatarUrl'>;
  className?: string;
}) {
  return (
    <span className={className}>
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : getUserInitial(user)}
    </span>
  );
}

function getFriendshipActionLabel(status: FriendshipStatus) {
  switch (status) {
    case 'self':
      return 'Это твой профиль';
    case 'friends':
      return 'Уже в друзьях';
    case 'incoming_pending':
      return 'Принять встречную заявку';
    case 'outgoing_pending':
      return 'Заявка отправлена';
    case 'blocked':
      return 'Пользователь заблокирован';
    case 'none':
      return 'Добавить в друзья';
  }
}

type AdminReport = {
  id: string; reason: string; details?: string | null; status: 'OPEN' | 'REVIEWED' | 'DISMISSED'; createdAt: string;
  reporter: PublicUser; reported: PublicUser;
};
type AdminSupportRequest = {
  id: string; email: string; subject: string; message: string; status: 'OPEN' | 'RESOLVED'; createdAt: string;
  user?: PublicUser | null;
};

function AdminPage() {
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [supportRequests, setSupportRequests] = useState<AdminSupportRequest[]>([]);
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function loadReports() {
    try {
      const [reportsRes, supportRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/admin/reports`, { credentials: 'include' }),
        fetch(`${BACKEND_URL}/api/admin/support-requests`, { credentials: 'include' }),
      ]);
      setAuthorized(reportsRes.ok && supportRes.ok);
      if (reportsRes.ok) setReports((await reportsRes.json()).reports || []);
      if (supportRes.ok) setSupportRequests((await supportRes.json()).supportRequests || []);
    } catch {
      setAuthorized(false);
    }
  }

  useEffect(() => { void loadReports(); }, []);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    const res = await fetch(`${BACKEND_URL}/api/admin/login`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login, password }),
    });
    if (!res.ok) { setError('Неверный логин или пароль'); return; }
    setPassword(''); setError(''); await loadReports();
  }

  async function setStatus(id: string, status: AdminReport['status']) {
    const res = await fetch(`${BACKEND_URL}/api/admin/reports/${encodeURIComponent(id)}`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
    });
    if (res.ok) await loadReports();
  }

  async function setSupportStatus(id: string, status: AdminSupportRequest['status']) {
    const res = await fetch(`${BACKEND_URL}/api/admin/support-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
    });
    if (res.ok) await loadReports();
  }

  return <main className="adminPage">
    <header className="adminHeader"><div><h1>Кто Там Admin</h1><p>Жалобы пользователей</p></div><button onClick={() => void loadReports()}>Обновить</button></header>
    <section className="adminCard">
      <h2>Жалобы</h2>
      <div className="adminTableWrap"><table><thead><tr><th>Дата</th><th>От кого</th><th>На кого</th><th>Причина</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody>{reports.length === 0 ? <tr><td colSpan={6}>Жалоб нет</td></tr> : reports.map((report) => <tr key={report.id}>
        <td>{new Date(report.createdAt).toLocaleString('ru-RU')}</td><td>{getUserName(report.reporter)}</td><td>{getUserName(report.reported)}</td>
        <td><b>{report.reason}</b>{report.details && <small>{report.details}</small>}</td><td>{report.status}</td>
        <td><button onClick={() => void setStatus(report.id, 'REVIEWED')}>Просмотрено</button><button className="danger" onClick={() => void setStatus(report.id, 'DISMISSED')}>Отклонить</button></td>
      </tr>)}</tbody></table></div>
    </section>
    <section className="adminCard">
      <h2>Поддержка</h2>
      <div className="adminTableWrap"><table><thead><tr><th>Дата</th><th>Email</th><th>Пользователь</th><th>Обращение</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody>{supportRequests.length === 0 ? <tr><td colSpan={6}>Обращений нет</td></tr> : supportRequests.map((request) => <tr key={request.id}>
        <td>{new Date(request.createdAt).toLocaleString('ru-RU')}</td><td>{request.email}</td><td>{request.user ? getUserName(request.user) : '—'}</td>
        <td><b>{request.subject}</b><small>{request.message}</small></td><td>{request.status}</td>
        <td><button onClick={() => void setSupportStatus(request.id, request.status === 'OPEN' ? 'RESOLVED' : 'OPEN')}>{request.status === 'OPEN' ? 'Закрыть' : 'Вернуть'}</button></td>
      </tr>)}</tbody></table></div>
    </section>
    {authorized === false && <div className="adminLoginBackdrop"><form className="adminLogin" onSubmit={signIn}><h2>Вход администратора</h2>
      <label>Логин<input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" /></label>
      <label>Пароль<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" /></label>
      {error && <div className="authError">{error}</div>}<button type="submit">Войти</button></form></div>}
  </main>;
}

const ProviderIcon = ({ provider }: { provider: 'apple' | 'facebook' | 'google' | 'vk' | 'yandex' }) => {
  if (provider === 'apple') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M16.37 1.43c0 1.18-.45 2.25-1.35 3.2-.98 1.02-2.06 1.59-3.2 1.49-.13-1.1.39-2.27 1.26-3.17.87-.91 2.32-1.6 3.29-1.52ZM20.68 17.16c-.54 1.25-.8 1.8-1.48 2.9-.96 1.46-2.31 3.28-3.98 3.3-1.49.02-1.87-.97-3.89-.96-2.02.01-2.42.98-3.9.96-1.67-.02-2.95-1.66-3.91-3.12-2.68-4.09-2.96-8.89-1.31-11.44 1.18-1.82 3.03-2.88 4.76-2.88 1.77 0 2.88.98 4.34.98 1.41 0 2.27-.98 4.31-.98 1.54 0 3.17.84 4.34 2.29-3.82 2.1-3.2 7.56.72 8.95Z" />
      </svg>
    );
  }

  if (provider === 'facebook') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.438H7.078v-3.49h3.047V9.416c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.513c-1.49 0-1.956.93-1.956 1.886v2.262h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z" />
      </svg>
    );
  }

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
