"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Maximize2, Mic, MicOff, Minimize2, Video } from "lucide-react";
import type { IceServerResponse, VideoSignal } from "@/lib/video-signaling";

type VideoStatus = "idle" | "requesting" | "connecting" | "connected" | "error";

export interface VideoChatHandle {
  receiveSignal: (callId: string, senderIndex: number, signal: unknown) => void;
  hangup: (notifyPartner?: boolean) => void;
}

interface VideoChatProps {
  conversationId: string;
  participantIndex: 1 | 2;
  connected: boolean;
  partnerOnline: boolean;
  getIceServers: () => Promise<IceServerResponse>;
  sendSignal: (callId: string, signal: VideoSignal) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isVideoSignal(value: unknown): value is VideoSignal {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (["ready", "hangup"].includes(value.type)) return true;
  if ((value.type === "offer" || value.type === "answer") && isRecord(value.description)) {
    return value.description.type === value.type && typeof value.description.sdp === "string" && value.description.sdp.length <= 12_000;
  }
  if (value.type === "ice-candidate" && isRecord(value.candidate)) {
    return typeof value.candidate.candidate === "string" && value.candidate.candidate.length <= 4_096;
  }
  return false;
}

function mediaAccessError(reason: unknown) {
  if (reason instanceof DOMException) {
    if (reason.name === "NotAllowedError" || reason.name === "SecurityError") {
      return "Camera or microphone access is blocked. Allow both for this site in your browser’s site controls, then try again.";
    }
    if (reason.name === "NotFoundError" || reason.name === "DevicesNotFoundError") {
      return "No camera or microphone was found. Connect a device and try again.";
    }
    if (reason.name === "NotReadableError" || reason.name === "TrackStartError") {
      return "Your camera or microphone is being used by another app. Close it there and try again.";
    }
  }
  return reason instanceof Error ? reason.message : "Could not access the camera and microphone.";
}

function videoConnectionError(turnAvailable: boolean | null) {
  if (turnAvailable === false) {
    return "You found a match, but this network needs a TURN relay. Set TURN_URLS and TURN_SHARED_SECRET in Vercel, then redeploy. Trying Wi-Fi may work meanwhile.";
  }
  return "You found a match, but video could not connect. Try switching between Wi-Fi and mobile data. If it keeps failing, check the TURN relay settings.";
}

export const VideoChat = forwardRef<VideoChatHandle, VideoChatProps>(function VideoChat({
  conversationId, participantIndex, connected, partnerOnline, getIceServers, sendSignal
}, ref) {
  const [status, setStatus] = useState<VideoStatus>("idle");
  const [message, setMessage] = useState("");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const statusRef = useRef<VideoStatus>("idle");
  const callIdRef = useRef<string | null>(null);
  const remoteReadyRef = useRef(false);
  const localReadyRef = useRef(false);
  const offerCreatedRef = useRef(false);
  const connectionTimeoutRef = useRef<number | null>(null);
  const turnAvailableRef = useRef<boolean | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const setCallStatus = useCallback((next: VideoStatus, nextMessage = "") => {
    statusRef.current = next;
    setStatus(next);
    setMessage(nextMessage);
  }, []);

  const clearConnectionTimeout = useCallback(() => {
    if (connectionTimeoutRef.current !== null) {
      window.clearTimeout(connectionTimeoutRef.current);
      connectionTimeoutRef.current = null;
    }
  }, []);

  const releaseMedia = useCallback((nextStatus: VideoStatus = "idle", nextMessage = "") => {
    clearConnectionTimeout();
    const peer = peerRef.current;
    peerRef.current = null;
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.oniceconnectionstatechange = null;
      peer.onconnectionstatechange = null;
      peer.close();
    }
    for (const track of localStreamRef.current?.getTracks() ?? []) track.stop();
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    callIdRef.current = null;
    localReadyRef.current = false;
    offerCreatedRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setMicEnabled(true);
    setCameraEnabled(true);
    setPlaybackBlocked(false);
    setCallStatus(nextStatus, nextMessage);
  }, [clearConnectionTimeout, setCallStatus]);

  const send = useCallback(async (signal: VideoSignal) => {
    const callId = callIdRef.current;
    if (!callId) throw new Error("This video session has ended.");
    await sendSignal(callId, signal);
  }, [sendSignal]);

  const scheduleConnectionTimeout = useCallback(() => {
    if (connectionTimeoutRef.current !== null || !peerRef.current) return;
    const peer = peerRef.current;
    connectionTimeoutRef.current = window.setTimeout(() => {
      connectionTimeoutRef.current = null;
      if (peerRef.current !== peer) return;
      if (peer.connectionState === "connected" || peer.iceConnectionState === "connected" || peer.iceConnectionState === "completed") {
        setCallStatus("connected", "You’re live. This video chat is not recorded.");
        return;
      }
      releaseMedia("error", videoConnectionError(turnAvailableRef.current));
    }, 30_000);
  }, [releaseMedia, setCallStatus]);

  const flushCandidates = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingCandidatesRef.current.splice(0);
    for (const candidate of candidates) await peer.addIceCandidate(candidate);
  }, []);

  const createOfferWhenReady = useCallback(async () => {
    const peer = peerRef.current;
    if (participantIndex !== 1 || !peer || !localReadyRef.current || !remoteReadyRef.current || offerCreatedRef.current) return;
    offerCreatedRef.current = true;
    try {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (peer.localDescription) await send({ type: "offer", description: peer.localDescription.toJSON() });
      scheduleConnectionTimeout();
      setCallStatus("connecting", "Both cameras are ready. Connecting securely…");
    } catch (reason) {
      releaseMedia("error", reason instanceof Error ? reason.message : "Could not start the video connection.");
    }
  }, [participantIndex, releaseMedia, scheduleConnectionTimeout, send, setCallStatus]);

  const createPeer = useCallback(async (stream: MediaStream) => {
    const config = await getIceServers();
    turnAvailableRef.current = config.turnAvailable;
    const peer = new RTCPeerConnection({ iceServers: config.iceServers });
    peerRef.current = peer;
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peer.onicecandidate = (event) => {
      if (event.candidate) void send({ type: "ice-candidate", candidate: event.candidate.toJSON() }).catch(() => undefined);
    };
    peer.ontrack = (event) => {
      let remote = remoteStreamRef.current;
      if (!remote) {
        remote = event.streams[0] ?? new MediaStream();
        remoteStreamRef.current = remote;
        setRemoteStream(remote);
      }
      if (!event.streams[0] && !remote.getTracks().some((track) => track.id === event.track.id)) remote.addTrack(event.track);
      setCallStatus("connecting", "Your video is ready. Connecting to your match…");
    };
    const updateConnection = () => {
      if (peer.connectionState === "connected" || peer.iceConnectionState === "connected" || peer.iceConnectionState === "completed") {
        clearConnectionTimeout();
        setCallStatus("connected", "You’re live. This video chat is not recorded.");
      } else if (peer.connectionState === "failed" || peer.iceConnectionState === "failed") {
        releaseMedia("error", videoConnectionError(config.turnAvailable));
      } else if (peer.connectionState === "disconnected" || peer.iceConnectionState === "disconnected") {
        setCallStatus("connecting", "Video connection interrupted. Trying to reconnect…");
        scheduleConnectionTimeout();
      } else if (peer.connectionState === "connecting" || peer.iceConnectionState === "checking") {
        scheduleConnectionTimeout();
      }
    };
    peer.onconnectionstatechange = updateConnection;
    peer.oniceconnectionstatechange = updateConnection;
    return peer;
  }, [clearConnectionTimeout, getIceServers, releaseMedia, scheduleConnectionTimeout, send, setCallStatus]);

  const startMedia = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera and microphone access needs a supported browser and a secure (HTTPS) connection.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: "user" } });
    localStreamRef.current = stream;
    setLocalStream(stream);
    await createPeer(stream);
  }, [createPeer]);

  const startVideo = useCallback(async () => {
    if (!connected || !partnerOnline || !["idle", "error"].includes(statusRef.current)) return;
    releaseMedia("requesting", "Connecting your camera automatically…");
    callIdRef.current = conversationId;
    setCallStatus("requesting", "Allow camera and microphone access if your browser asks.");
    try {
      await startMedia();
      localReadyRef.current = true;
      setCallStatus("connecting", "Camera ready. Connecting to your match…");
      await send({ type: "ready" });
      scheduleConnectionTimeout();
      await createOfferWhenReady();
    } catch (reason) {
      releaseMedia("error", mediaAccessError(reason));
    }
  }, [connected, partnerOnline, releaseMedia, conversationId, setCallStatus, startMedia, send, scheduleConnectionTimeout, createOfferWhenReady]);

  const hangup = useCallback((notifyPartner = true) => {
    if (notifyPartner) void send({ type: "hangup" }).catch(() => undefined);
    releaseMedia("idle", "Video ended. Your text chat is still open.");
  }, [releaseMedia, send]);

  const receiveSignal = useCallback((callId: string, senderIndex: number, signalValue: unknown) => {
    if ((senderIndex !== 1 && senderIndex !== 2) || senderIndex === participantIndex || !isVideoSignal(signalValue)) return;
    const signal = signalValue;

    if (signal.type === "ready") {
      if (callId !== conversationId) return;
      remoteReadyRef.current = true;
      if (!callIdRef.current) callIdRef.current = conversationId;
      void createOfferWhenReady();
      return;
    }
    if (callIdRef.current !== callId) return;
    if (signal.type === "hangup") {
      releaseMedia("error", "The other person left video. Skip to connect with someone new.");
      return;
    }

    void (async () => {
      const peer = peerRef.current;
      if (signal.type === "offer") {
        if (participantIndex !== 2 || !peer) return;
        await peer.setRemoteDescription(signal.description);
        await flushCandidates(peer);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        if (peer.localDescription) await send({ type: "answer", description: peer.localDescription.toJSON() });
        scheduleConnectionTimeout();
        setCallStatus("connecting", "Video is connecting…");
      } else if (signal.type === "answer") {
        if (participantIndex !== 1 || !peer) return;
        await peer.setRemoteDescription(signal.description);
        await flushCandidates(peer);
      } else if (signal.type === "ice-candidate") {
        if (!peer || !peer.remoteDescription) pendingCandidatesRef.current.push(signal.candidate);
        else await peer.addIceCandidate(signal.candidate);
      }
    })().catch((reason: unknown) => {
      releaseMedia("error", reason instanceof Error ? reason.message : "Video negotiation failed. Please retry.");
    });
  }, [conversationId, createOfferWhenReady, flushCandidates, participantIndex, releaseMedia, scheduleConnectionTimeout, send, setCallStatus]);

  useImperativeHandle(ref, () => ({ receiveSignal, hangup }), [receiveSignal, hangup]);

  useEffect(() => {
    if (!connected || !partnerOnline) return;
    if (statusRef.current === "idle") void startVideo();
  }, [connected, partnerOnline, startVideo]);

  useEffect(() => {
    if (!partnerOnline && statusRef.current !== "idle") releaseMedia("idle", "The other person disconnected. Looking for a new match is up to you.");
  }, [partnerOnline, releaseMedia]);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video) return;
    video.srcObject = remoteStream;
    if (!remoteStream) return;
    void video.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
  }, [remoteStream]);
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);
  useEffect(() => () => releaseMedia("idle"), [releaseMedia, conversationId]);

  const statusText = message || (status === "connected"
    ? "You’re live. This video chat is not recorded."
    : status === "requesting"
      ? "Allow camera and microphone access if your browser asks."
      : status === "error"
        ? "Camera setup needs attention."
        : status === "connecting"
          ? "Connecting to your match…"
          : "Video starts automatically when you’re matched.");

  const toggleFullscreen = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      setMessage("Full-screen view is unavailable in this browser.");
    }
  };

  return <section className="video-chat" aria-label="One-to-one video chat">
    <div ref={stageRef} className={`video-stage ${remoteStream ? "has-remote-video" : ""}`}>
      {remoteStream
        ? <video ref={remoteVideoRef} className="remote-video" autoPlay playsInline aria-label="Your match’s video" />
        : <div className="video-placeholder">
          {status === "connecting" || status === "requesting" ? <LoaderCircle size={28} className="animate-spin" /> : <Video size={29} />}
          <strong>{status === "error" ? "Video couldn’t start" : status === "connected" ? "Waiting for their camera" : status === "idle" ? "Waiting for video" : "Connecting video"}</strong>
          <span>{status === "error" ? message : "Your camera preview stays private to this chat."}</span>
        </div>}
      {remoteStream && playbackBlocked && <button type="button" className="video-play-prompt" onClick={() => {
        const video = remoteVideoRef.current;
        if (video) void video.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
      }}>Tap to play video and audio</button>}
      {localStream && <div className="local-video-tile"><video ref={localVideoRef} autoPlay muted playsInline aria-label="Your camera preview" /><span className="local-video-label">YOU</span>{!cameraEnabled && <span className="video-tile-off"><CameraOff size={16} /> Camera off</span>}</div>}
      <span className={`video-live-indicator ${status === "connected" ? "is-live" : ""}`}><i />{status === "connected" ? "LIVE" : status === "error" ? "VIDEO ISSUE" : "PRIVATE"}</span>
      <button type="button" className="video-fullscreen-button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? "Exit full screen" : "View video full screen"} title={isFullscreen ? "Exit full screen" : "View video full screen"}>{isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
    </div>
    <div className="video-control-row">
      <div className="video-call-copy"><strong>1:1 video</strong><span role="status">{statusText}</span></div>
      <div className="video-buttons">
        {localStream && <>
          <button type="button" className={`video-control ${micEnabled ? "" : "is-off"}`} aria-label={micEnabled ? "Mute microphone" : "Turn microphone on"} title={micEnabled ? "Mute microphone" : "Turn microphone on"} onClick={() => {
            const next = !micEnabled;
            for (const track of localStreamRef.current?.getAudioTracks() ?? []) track.enabled = next;
            setMicEnabled(next);
          }}>{micEnabled ? <Mic size={16} /> : <MicOff size={16} />}</button>
          <button type="button" className={`video-control ${cameraEnabled ? "" : "is-off"}`} aria-label={cameraEnabled ? "Turn camera off" : "Turn camera on"} title={cameraEnabled ? "Turn camera off" : "Turn camera on"} onClick={() => {
            const next = !cameraEnabled;
            for (const track of localStreamRef.current?.getVideoTracks() ?? []) track.enabled = next;
            setCameraEnabled(next);
          }}>{cameraEnabled ? <Camera size={16} /> : <CameraOff size={16} />}</button>
        </>}
        {status === "error" && <button type="button" className="button button-primary video-retry" disabled={!connected || !partnerOnline} onClick={() => void startVideo()}><Video size={15} /> Retry video</button>}
      </div>
    </div>
    <p className="video-privacy-note">Choosing video starts your camera after a match. Your browser may ask permission once; calls are not recorded.</p>
  </section>;
});
