export type Role = 'caller' | 'callee';

export function createPeerConnection(onRemoteStream: (s: MediaStream) => void) {
  const pc = new RTCPeerConnection(import.meta.env.VITE_BACKEND_URL ? {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  } : {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      {
        urls: [
          "turn:freefaint.ru:3478?transport=udp",
          "turn:freefaint.ru:3478?transport=tcp",
        ],
        username: "user",
        credential: "pass2-25",
      },
    ],
    // для теста на 5 минут можно вот так:
    // iceTransportPolicy: "relay",
  });

  pc.ontrack = (ev) => {
    const [stream] = ev.streams;
    if (stream) onRemoteStream(stream);
  };

  return pc;
}