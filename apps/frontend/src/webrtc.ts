export type Role = 'caller' | 'callee';

export function createPeerConnection(onRemoteStream: (s: MediaStream) => void) {
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  pc.ontrack = (ev) => {
    const [stream] = ev.streams;
    if (stream) onRemoteStream(stream);
  };

  return pc;
}