import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { createPeerConnection } from './webrtc';
import LogoSvg from './logo.svg?react';
import { MediaContext } from './context/Media.provider';
import Camera from './assets/camera-svgrepo-com.svg?react';
import CameraOff from './assets/camera-slash-svgrepo-com.svg?react';
import Mic from './assets/mic-svgrepo-com.svg?react';
import MicOff from './assets/mic-off-svgrepo-com.svg?react';
import Sound from './assets/sound-loud-filled-svgrepo-com.svg?react';
import SoundOff from './assets/sound-off-filled-svgrepo-com.svg?react';
import Play from './assets/play-svgrepo-com.svg?react';
import Stop from './assets/stop-svgrepo-com.svg?react';
import { Space } from './components/space';
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || window.location.origin;
const BACKEND_ORIGIN = new URL(BACKEND_URL, window.location.origin).origin;
export default function App() {
    const mediaContext = useContext(MediaContext);
    const [status, setStatus] = useState('idle');
    const [socketId, setSocketId] = useState('');
    const [peerId, setPeerId] = useState('');
    const [role, setRole] = useState('caller');
    const [socketReady, setSocketReady] = useState(false);
    const remoteVideoRef = useRef(null);
    const socketRef = useRef(null);
    const pcRef = useRef(null);
    const peerIdRef = useRef('');
    useEffect(() => {
        peerIdRef.current = peerId;
    }, [peerId]);
    const autoMatchRef = useRef(true);
    const joiningRef = useRef(false);
    async function safeJoin() {
        if (!socketRef.current)
            return;
        if (joiningRef.current)
            return;
        joiningRef.current = true;
        try {
            await ensureLocalMedia();
            await join();
        }
        finally {
            // небольшой debounce, чтобы не заспамить сервер
            setTimeout(() => { joiningRef.current = false; }, 500);
        }
    }
    async function ensureLocalMedia() {
        await mediaContext?.start();
        return mediaContext?.streamRef.current;
    }
    function cleanupPeer() {
        try {
            pcRef.current?.close();
        }
        catch { }
        pcRef.current = null;
        if (remoteVideoRef.current)
            remoteVideoRef.current.srcObject = null;
        setPeerId('');
        setStatus('waiting');
    }
    async function createPC() {
        const s = socketRef.current;
        if (!s)
            throw new Error('socket not ready');
        const pc = createPeerConnection((remoteStream) => {
            if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = remoteStream;
                // На всякий — иногда autoplay тупит
                remoteVideoRef.current.play().catch(() => { });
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
    async function handleMatch({ peerId, role }) {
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
    async function handleSignal(from, payload) {
        // режем мусор
        if (from !== peerIdRef.current)
            return;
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
            }
            catch (e) {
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
        if (!s)
            return;
        if (!s.connected) {
            await new Promise((resolve) => s.once('connect', () => resolve()));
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
        s.on('ready', (data) => setSocketId(data.socketId));
        s.on('match:waiting', () => setStatus('waiting'));
        s.on('match:found', (data) => void handleMatch(data));
        s.on('signal', (data) => void handleSignal(data.from, data.payload));
        s.on('peer:ended', () => {
            cleanupPeer();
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
    const [remoteFit, setRemoteFit] = useState('cover');
    const dotClass = status === 'in_call'
        ? 'dotInCall'
        : status === 'waiting'
            ? 'dotWaiting'
            : 'dotIdle';
    const [controls, showControls] = useState(true);
    const [sinkId, setSinkId] = useState('default');
    const [authOpen, setAuthOpen] = useState(false);
    const [authUser, setAuthUser] = useState(null);
    // Чтобы понимать, был ли автосвитч уже сделан
    const autoSwitchedRef = useRef(false);
    async function applySink(deviceId) {
        const el = remoteVideoRef.current; // можно и video, audio часть тоже туда
        if (!el)
            return;
        // setSinkId не везде существует
        const anyEl = el;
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
            if (!pc)
                return;
            const sender = pc.getSenders().find(s => s.track?.kind === 'video');
            sender?.replaceTrack(newTrack);
        });
        mediaContext?.setOnAudioTrackChanged?.((newTrack) => {
            const pc = pcRef.current;
            if (!pc)
                return;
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
    ];
    async function loadCurrentUser() {
        const res = await fetch(`${BACKEND_URL}/api/user`, {
            credentials: 'include',
        });
        if (!res.ok)
            return;
        const json = await res.json();
        setAuthUser(json.user || null);
    }
    async function applyAuthResult() {
        await loadCurrentUser();
        setAuthOpen(false);
    }
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get('auth') !== 'success')
            return;
        if (window.opener && window.opener !== window) {
            window.opener.postMessage({
                ok: true,
                provider: params.get('provider') || '',
                userId: params.get('userId') || '',
            }, window.location.origin);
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
        const onMessage = (event) => {
            if (event.origin !== window.location.origin && event.origin !== BACKEND_ORIGIN)
                return;
            const data = event.data;
            if (!data?.ok || !data.provider || !data.userId)
                return;
            void applyAuthResult();
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);
    function startAuth(provider) {
        const popup = window.open(`${BACKEND_URL}/auth/${provider}`, 'whoisit_oauth', 'popup=yes,width=520,height=720,noopener,noreferrer');
        if (!popup) {
            window.location.href = `${BACKEND_URL}/auth/${provider}`;
            return;
        }
        setAuthOpen(false);
    }
    return (_jsxs("div", { className: "stage", onClick: () => showControls(val => !val), children: [_jsx(Space, {}), _jsx("video", { ref: remoteVideoRef, className: `remoteVideo ${remoteFit} ${dotClass === 'dotInCall' ? 'visible' : ''}`, autoPlay: true, playsInline: true }), _jsx("div", { className: `localPip ${mediaContext?.portrait ? 'portrait' : ''} ${mediaContext?.started && showSelfVideo ? 'visible' : ''}`, children: _jsx("video", { ref: mediaContext?.myVideoRef, autoPlay: true, playsInline: true, muted: true }) }), _jsxs("div", { className: `topBar`, children: [_jsx(LogoSvg, { className: `logo ${controls ? 'visible' : ''} ${dotClass !== 'dotInCall' ? 'full' : ''}` }), _jsxs("div", { className: "topActions", children: [_jsx("button", { className: "authTrigger", onClick: () => setAuthOpen(true), children: authUser ? `Вошел: ${authUser.accounts?.[0]?.provider || 'user'}` : 'Войти' }), _jsx("div", { className: `statusDot ${controls ? 'visible' : ''} ${dotClass}`, title: status })] })] }), authOpen && (_jsx("div", { className: "authOverlay", onClick: (e) => {
                    e.stopPropagation();
                    setAuthOpen(false);
                }, children: _jsxs("div", { className: "authModal", onClick: (e) => e.stopPropagation(), children: [_jsxs("div", { className: "authHeader", children: [_jsx("span", { className: "authTitle", children: "\u0412\u0445\u043E\u0434" }), _jsx("button", { className: "authClose", onClick: () => setAuthOpen(false), children: "\u00D7" })] }), _jsx("div", { className: "authButtons", children: authProviders.map((provider) => (_jsx("button", { className: `authProvider authProvider-${provider.id}`, onClick: () => startAuth(provider.id), children: provider.label }, provider.id))) })] }) })), _jsxs("div", { className: `controls ${controls ? 'visible' : ''}`, onClick: e => e.stopPropagation(), children: [status === 'idle' && (_jsx("button", { className: "kt-btn", onClick: () => safeJoin(), children: _jsx(Play, { className: "icon" }) })), status !== 'idle' && (_jsx("button", { className: "kt-btn", onClick: () => {
                            mediaContext?.stop();
                            setStatus('idle');
                            setDate(Date.now());
                        }, children: _jsx(Stop, { className: 'icon' }) })), mediaContext?.started && status === 'in_call' && (_jsx("button", { className: "kt-btn", onClick: () => setRemoteFit((v) => (v === 'cover' ? 'contain' : 'cover')), children: "\u26F6" })), mediaContext?.started && (_jsx("button", { className: "kt-btn", onClick: () => mediaContext.setMicEnabled(!mediaContext.micEnabled), children: mediaContext.micEnabled ? _jsx(Mic, { className: "icon" }) : _jsx(MicOff, { className: "icon" }) })), mediaContext?.started && (_jsxs("div", { className: 'column', children: [mediaContext.cameras.length > 2 && (_jsx(Select, { value: mediaContext.cameras.find(i => i.deviceId === mediaContext.currentCameraId) || mediaContext.cameras[0], values: mediaContext.cameras, Item: ({ item, selected, onClick }) => (_jsx("a", { href: "#", className: `block ${selected ? 'selected' : ''}`, onClick: onClick, children: item.label })), onChange: v => v && mediaContext.switchVideoDevice(v.deviceId), children: "..." })), _jsx("button", { className: "kt-btn", onClick: () => mediaContext.setCameraEnabled(!mediaContext.camEnabled), children: mediaContext.camEnabled ? _jsx(Camera, { className: "icon" }) : _jsx(CameraOff, { className: "icon" }) })] })), mediaContext?.started && (_jsxs("div", { className: 'column', children: [mediaContext.outputs.length > 2 && (_jsx(Select, { value: mediaContext.outputs.find(i => i.deviceId === sinkId) || mediaContext.outputs[0], values: mediaContext.outputs, Item: ({ item, selected, onClick }) => (_jsx("a", { href: "#", className: `block ${selected ? 'selected' : ''}`, onClick: onClick, children: item.label })), onChange: v => {
                                    if (!v)
                                        return;
                                    console.log(v, mediaContext.mics.find(i => i.groupId === v.groupId));
                                    mediaContext.setMic(mediaContext.mics.find(i => i.groupId === v.groupId).deviceId);
                                    applySink(v.deviceId);
                                }, children: "..." })), _jsx("button", { className: "kt-btn", onClick: () => {
                                    if (remoteVideoRef?.current) {
                                        setSilence(!remoteVideoRef.current.muted);
                                        remoteVideoRef.current.muted = !remoteVideoRef.current.muted;
                                    }
                                }, children: !silence ? _jsx(Sound, { className: "icon" }) : _jsx(SoundOff, { className: "icon" }) })] }))] })] }));
}
const Select = ({ value, values, Item, onChange, children }) => {
    const [opened, setOpened] = useState(false);
    return (_jsxs("div", { children: [_jsx(ClickAwayListener, { onClickAway: () => setOpened(false), className: `popup ${opened ? 'visible' : ''}`, children: values.map((d, i) => (_jsx(Item, { item: d, selected: d === value, onClick: () => { setOpened(false); onChange(d); } }, i))) }), _jsx("button", { className: "selectButton", onClick: () => setOpened(bool => !bool), children: children })] }));
};
const ClickAwayListener = ({ onClickAway, children, ...props }) => {
    const ref = useRef(null);
    useEffect(() => {
        function handleClick(event) {
            if (ref.current && !ref.current.contains(event.target)) {
                onClickAway();
            }
        }
        document.addEventListener('mousedown', handleClick);
        return () => {
            document.removeEventListener('mousedown', handleClick);
        };
    }, [onClickAway]);
    return _jsx("div", { ref: ref, ...props, children: children });
};
