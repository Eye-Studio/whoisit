import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

type MediaState = {
  started: boolean;
  portrait?: boolean;
  videoAspectRatio: number;
  micEnabled: boolean;
  camEnabled: boolean;

  currentCameraId: string | null;

  // ВАЖНО: currentMic — целиком объект
  currentMic: MediaDeviceInfo;

  cameras: MediaDeviceInfo[];
  // ВАЖНО: mics — только default + “валидные гарнитурные”
  mics: MediaDeviceInfo[];

  // (не просил, но полезно для выбора динамика по groupId)
  outputs: MediaDeviceInfo[];
};

type MediaApi = MediaState & {
  streamRef: React.MutableRefObject<MediaStream | null>;
  myVideoRef: React.RefObject<HTMLVideoElement>;

  start: () => Promise<void>;
  stop: () => void;

  nextCamera: () => Promise<void>;
  setCameraEnabled: (v: boolean) => void;

  toggleMic: () => void;
  setMicEnabled: (v: boolean) => void;

  // ручной выбор микрофона (deviceId из списка mics)
  setMic: (deviceId: string) => Promise<void>;

  // полезно для WebRTC replaceTrack на уровне CallProvider
  getAudioTrack: () => MediaStreamTrack | null;
  getVideoTrack: () => MediaStreamTrack | null;

  switchVideoDevice: (deviceId: string) => Promise<void>;
  setOnVideoTrackChanged: (cb: ((t: MediaStreamTrack) => void) | null) => void;
  setOnAudioTrackChanged: (cb: ((t: MediaStreamTrack) => void) | null) => void;
};

export const MediaContext = createContext<MediaApi | null>(null);

export function useMedia() {
  const ctx = useContext(MediaContext);
  if (!ctx) throw new Error('useMedia must be used within MediaProvider');
  return ctx;
}

const DEFAULT_MIC = {
  deviceId: 'default',
  label: 'Microphone (Default)',
  groupId: 'default',
  kind: 'audioinput' as const,
  isDefault: true,
  toJSON: () => ''
};

async function enumerateAll() {
  const devices = await navigator.mediaDevices.enumerateDevices();

  const cameras = devices
    .filter((d) => d.kind === 'videoinput');

  const micsRaw = devices
    .filter((d) => d.kind === 'audioinput' && devices.find(o => o.kind === 'audiooutput' && o.groupId === d.groupId));

  const outputs = devices
    .filter((d) => d.kind === 'audiooutput' && devices.find(o => o.kind === 'audiooutput' && o.groupId === d.groupId));

  return { cameras, micsRaw, outputs };
}

function videoConstraints(deviceId?: string | null): MediaTrackConstraints {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    width: { ideal: 1280, max: 1920 },
    height: { ideal: 720, max: 1080 },
    frameRate: { ideal: 30, max: 30 },
    aspectRatio: { ideal: 16 / 9 },
    resizeMode: { ideal: 'none' },
  } as MediaTrackConstraints;
}

export function MediaProvider({ children }: { children: React.ReactNode }) {
  const streamRef = useRef<MediaStream | null>(null);
  const myVideoRef = useRef<HTMLVideoElement | null>(null);

  const [started, setStarted] = useState(false);
  const [portait, setPortrait] = useState(false);
  const [videoAspectRatio, setVideoAspectRatio] = useState(16 / 9);

  const [micEnabled, setMicEnabledState] = useState(true);
  const [camEnabled, setCamEnabledState] = useState(true);

  const [currentCameraId, setCurrentCameraId] = useState<string | null>(null);

  // внутренний id текущего микрофона (default или конкретный deviceId)
  const [currentMicId, setCurrentMicId] = useState<string>(DEFAULT_MIC.deviceId);
  // наружу отдаём объект
  const [currentMic, setCurrentMic] = useState<MediaDeviceInfo>(DEFAULT_MIC);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([DEFAULT_MIC]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);

  const outputsRef = useRef<MediaDeviceInfo[]>([]);
  const micsRawRef = useRef<MediaDeviceInfo[]>([]);
  const autoMicSwitchLockRef = useRef(false);

  const onVideoTrackChangedRef = useRef<((t: MediaStreamTrack) => void) | null>(null);

  const setOnVideoTrackChanged = (cb: ((t: MediaStreamTrack) => void) | null) => {
    onVideoTrackChangedRef.current = cb;
  };

  const onAudioTrackChangedRef = useRef<((t: MediaStreamTrack) => void) | null>(null);

  const setOnAudioTrackChanged = (cb: ((t: MediaStreamTrack) => void) | null) => {
    onAudioTrackChangedRef.current = cb;
  }

  const attachToMyVideo = useCallback(() => {
    const v = myVideoRef.current;
    const s = streamRef.current;
    if (!v || !s) return;

    v.srcObject = s;
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    v.play().catch(() => {});
    const syncGeometry = () => {
      const settings = s.getVideoTracks()[0]?.getSettings();
      const width = v.videoWidth || settings?.width || 0;
      const height = v.videoHeight || settings?.height || 0;
      if (width > 0 && height > 0) {
        setPortrait(height > width);
        setVideoAspectRatio(width / height);
      }
    };
    v.onloadedmetadata = syncGeometry;
    v.onresize = syncGeometry;
    syncGeometry();
  }, []);

  // --- core: refresh devices + apply filtering rules ---
  const refreshDevices = useCallback(async () => {
    const { cameras, micsRaw, outputs } = await enumerateAll();

    outputsRef.current = outputs;
    micsRawRef.current = micsRaw;

    setCameras(cameras);
    setOutputs(outputs);

    // группы, где есть хотя бы один output
    const outputGroups = new Set(outputs.filter((o) => o.groupId).map((o) => o.groupId));

    // показываем только default + мики, у которых есть output в группе
    const headsetMics = micsRaw.filter((m) => m.groupId && outputGroups.has(m.groupId));
    const visibleMics: MediaDeviceInfo[] = [DEFAULT_MIC, ...headsetMics];

    setMics(visibleMics);

    // если текущая камера исчезла — откат на первую доступную
    if (currentCameraId && !cameras.some((d) => d.deviceId === currentCameraId)) {
      setCurrentCameraId(cameras[0]?.deviceId ?? null);
    }

    // если текущий микрофон исчез — откат на default (и реально переключим трек если стрим жив)
    if (currentMicId !== 'default') {
      const stillExists = micsRaw.some((d) => d.deviceId === currentMicId);
      if (!stillExists) {
        setCurrentMicId('default');
        setCurrentMic(DEFAULT_MIC);

        // если стрим уже есть — переключаем аудио на default
        if (streamRef.current) {
          try {
            await switchMicrophone('default');
          } catch {
            // ну упало и упало, главное — состояние сбросили
          }
        }
      }
    } else {
      // currentMicId === default — просто держим объект синхронным
      setCurrentMic(DEFAULT_MIC);
    }
  }, [currentCameraId, currentMicId]);

  // --- switch mic: replace audio track in current stream ---
  const switchMicrophone = useCallback(
    async (deviceId: string) => {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId === 'default' ? true : { deviceId: { exact: deviceId } },
        video: false,
      });

      const newAudioTrack = micStream.getAudioTracks()[0];
      if (!newAudioTrack) return;
      onAudioTrackChangedRef.current?.(newAudioTrack);

      const s = streamRef.current;
      if (s) {
        s.getAudioTracks().forEach((t) => {
          s.removeTrack(t);
          t.stop();
        });
        s.addTrack(newAudioTrack);

        // сохраняем mute state
        newAudioTrack.enabled = micEnabled;
      } else {
        // если вдруг стрима нет — создадим
        streamRef.current = new MediaStream([newAudioTrack]);
      }

      // обновляем currentMic объект
      if (deviceId === 'default') {
        setCurrentMicId('default');
        setCurrentMic(DEFAULT_MIC);
        attachToMyVideo();
        return;
      }

      // ищем в наших видимых микрофонах (там только валидные)
      const found = mics.find((x) => x.deviceId === deviceId);
      setCurrentMicId(deviceId);
      setCurrentMic(
        found ?? mics[0],
      );

      attachToMyVideo();
    },
    [attachToMyVideo, micEnabled, mics],
  );

  const start = useCallback(async () => {
    // уже стартовали
    if (streamRef.current) {
      setStarted(true);
      attachToMyVideo();
      
      const track = streamRef.current.getVideoTracks()[0];
      const portrait = track?.getSettings().height! > track?.getSettings().width!;
      // console.log(track?.getSettings().height!, track?.getSettings().width!)
      setPortrait(portrait);

      await refreshDevices();
      return;
    }

    // start -> получаем audio+video. mic по текущему currentMicId (default или выбранный)
    const constraints: MediaStreamConstraints = {
      audio: currentMicId === 'default' ? true : { deviceId: { exact: currentMicId } },
      video: videoConstraints(currentCameraId),
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    streamRef.current = stream;

    const aTrack = stream.getAudioTracks()[0];
    const vTrack = stream.getVideoTracks()[0];

    setMicEnabledState(aTrack ? aTrack.enabled : true);
    setCamEnabledState(vTrack ? vTrack.enabled : true);

    setStarted(true);
    attachToMyVideo();

    const portrait = vTrack?.getSettings().height! > vTrack?.getSettings().width!;
    // console.log(vTrack?.getSettings().height!, vTrack?.getSettings().width!)
    setPortrait(portrait);

    // после разрешения labels станут нормальными
    await refreshDevices();

    // синхронизируем currentMic объект
    if (currentMicId === 'default') {
      setCurrentMic(DEFAULT_MIC);
    } else {
      // если вдруг выбранный mic невалидный — откат
      const exists = micsRawRef.current.some((d) => d.deviceId === currentMicId);
      if (!exists) {
        setCurrentMicId('default');
        setCurrentMic(DEFAULT_MIC);
        await switchMicrophone('default');
      }
    }
  }, [attachToMyVideo, currentCameraId, currentMicId, refreshDevices, switchMicrophone]);

  const stop = useCallback(() => {
    const s = streamRef.current;
    if (s) {
      s.getTracks().forEach((t) => t.stop());
    }
    streamRef.current = null;
    if (myVideoRef.current) myVideoRef.current.srcObject = null;

    setStarted(false);
    setMicEnabledState(true);
    setCamEnabledState(true);

    // откат выбранного микрофона на default (чтобы при следующем старте не залипло)
    setCurrentMicId('default');
    setCurrentMic(DEFAULT_MIC);
    autoMicSwitchLockRef.current = false;
  }, []);

  const toggleMic = useCallback(() => {
    const s = streamRef.current;
    const track = s?.getAudioTracks()?.[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicEnabledState(track.enabled);
  }, []);

  const setMicEnabled = useCallback((v: boolean) => {
    const s = streamRef.current;
    const track = s?.getAudioTracks()?.[0];
    if (!track) return;
    track.enabled = v;
    setMicEnabledState(track.enabled);
  }, []);

  const setCameraEnabled = useCallback((v: boolean) => {
    const s = streamRef.current;
    const track = s?.getVideoTracks()?.[0];
    if (!track) return;
    track.enabled = v;
    setCamEnabledState(track.enabled);
  }, []);

  const switchVideoDevice = useCallback(
    async (deviceId: string) => {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints(deviceId),
        audio: false,
      });

      const newTrack = newStream.getVideoTracks()[0];
      onVideoTrackChangedRef.current?.(newTrack);

      if (!newTrack) return;

      const s = streamRef.current;
      if (!s) {
        streamRef.current = new MediaStream([newTrack]);
        attachToMyVideo();

        const portrait = newTrack.getSettings().height! > newTrack.getSettings().width!;
        // console.log(newTrack?.getSettings().height!, newTrack?.getSettings().width!)
        setPortrait(portrait);

        setCurrentCameraId(deviceId);
        setStarted(true);
        return;
      }

      s.getVideoTracks().forEach((t) => {
        s.removeTrack(t);
        t.stop();
      });
      s.addTrack(newTrack);

      newTrack.enabled = camEnabled;

      setCurrentCameraId(deviceId);
      attachToMyVideo();

      const portrait = newTrack.getSettings().height! > newTrack.getSettings().width!;
      // console.log(newTrack?.getSettings().height!, newTrack?.getSettings().width!)
      setPortrait(portrait);
    },
    [attachToMyVideo, camEnabled],
  );

  const nextCamera = useCallback(async () => {
    // если камер нет — обновим
    if (!cameras.length) await refreshDevices();

    const list = cameras.length ? cameras : (await enumerateAll()).cameras;
    if (!list.length) return;

    const current = currentCameraId;
    const idx = current ? list.findIndex((d) => d.deviceId === current) : -1;
    const next = list[(idx + 1) % list.length];
    if (!next) return;

    await switchVideoDevice(next.deviceId);
  }, [cameras, currentCameraId, refreshDevices, switchVideoDevice]);

  const setMic = useCallback(
    async (deviceId: string) => {
      // пользователь явно выбрал mic — блокируем авто-пересадку
      autoMicSwitchLockRef.current = true;
      await switchMicrophone(deviceId);
    },
    [switchMicrophone],
  );

  const getAudioTrack = useCallback(
    () => streamRef.current?.getAudioTracks()?.[0] ?? null,
    [],
  );
  const getVideoTrack = useCallback(
    () => streamRef.current?.getVideoTracks()?.[0] ?? null,
    [],
  );

  // devicechange: обновляем списки + авто-переключение на гарнитуру
  useEffect(() => {
    const handler = async () => {
      await refreshDevices();

      // авто-переключение на гарнитуру:
      // только если текущий mic = default и пользователь не делал ручной выбор
      // if (currentMicId !== 'default') return;
      // if (autoMicSwitchLockRef.current) return;

      // const outs = outputsRef.current;
      // const outputGroups = new Set(outs.filter((o) => o.groupId).map((o) => o.groupId));

      // // кандидаты в mics: default + валидные (уже отфильтрованы)
      // const candidate = mics.find(
      //   (m) => m.kind === 'audioinput' && m.groupId && outputGroups.has(m.groupId),
      // );

      // if (!candidate) return;

      // // переключаемся на mic гарнитуры
      // try {
      //   await switchMicrophone(candidate.deviceId);
      // } catch {
      //   // игнор
      // }
    };

    navigator.mediaDevices.addEventListener('devicechange', handler);
    return () => navigator.mediaDevices.removeEventListener('devicechange', handler);
  }, [currentMicId, mics, refreshDevices, switchMicrophone]);

  // initial devices load (labels будут пустые до permissions — норм)
  useEffect(() => {
    refreshDevices().catch(() => {});
  }, [refreshDevices]);

  const value: MediaApi = useMemo(
    () => ({
      streamRef,
      myVideoRef,

      started,
      micEnabled,
      camEnabled,

      currentCameraId,
      currentMic,

      cameras,
      mics,
      outputs,
      portrait: portait,
      videoAspectRatio,

      start,
      stop,

      nextCamera,
      setCameraEnabled,

      toggleMic,
      setMicEnabled,
      setMic,

      getAudioTrack,
      getVideoTrack,

      switchVideoDevice,
      setOnVideoTrackChanged,
      setOnAudioTrackChanged
    }),
    [
      started,
      portait,
      videoAspectRatio,
      micEnabled,
      camEnabled,
      currentCameraId,
      currentMic,
      cameras,
      mics,
      outputs,
      start,
      stop,
      nextCamera,
      setCameraEnabled,
      toggleMic,
      setMicEnabled,
      setMic,
      getAudioTrack,
      getVideoTrack,
      switchVideoDevice,
      onVideoTrackChangedRef,
      setOnAudioTrackChanged
    ],
  );

  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}
