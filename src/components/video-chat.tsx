"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Camera, CameraOff, LoaderCircle, Mic, MicOff, PhoneOff, Video } from "lucide-react";
import type { IceServerResponse, VideoSignal } from "@/lib/video-signaling";

type VideoStatus = "idle" | "requesting" | "waiting" | "incoming" | "connecting" | "connected" | "declined" | "error";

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
  if (["invite", "accept", "decline", "hangup"].includes(value.type)) return true;
  if ((value.type === "offer" || value.type === "answer") && isRecord(value.description)) {
    return (value.description.type === value.type) && typeof value.description.sdp === "string" && value.description.sdp.length <= 12_000;
  }
  if (value.type === "ice-candidate" && isRecord(value.candidate)) {
    return typeof value.candidate.candidate === "string" && value.candidate.candidate.length <= 4_096;
  }
  return false;
}

function callStatusText(status: VideoStatus, message: string) {
  if (message) return message;
  switch (status) {
    case "requesting": return "Allow camera and microphone access to continue.";
    case "waiting": return "Your camera is ready. Waiting for them to accept.";
    case "incoming": return "Someone would like to start a video chat.";
    case "connecting": return "Connecting your video call…";
    case "connected": return "Video connected. Your call is not recorded.";
    case "declined": return "They’re not available for video right now. Text chat is still open.";
    case "error": return "Video could not start. Check camera permission and your network, then try again.";
    default: return "Video is off. Choose Start video when you’re ready.";
  }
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
  const statusRef = useRef<VideoStatus>("idle");
  const callIdRef = useRef<string | null>(null);
  const offererIndexRef = useRef<1 | 2 | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const setCallStatus = useCallback((next: VideoStatus, nextMessage = "") => {
    statusRef.current = next;
    setStatus(next);
    setMessage(nextMessage);
  }, []);

  const releaseMedia = useCallback((nextStatus: VideoStatus = "idle", nextMessage = "") => {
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
    offererIndexRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMicEnabled(true);
    setCameraEnabled(true);
    setPlaybackBlocked(false);
    setCallStatus(nextStatus, nextMessage);
  }, [setCallStatus]);

  const send = useCallback(async (signal: VideoSignal) => {
    const callId = callIdRef.current;
    if (!callId) throw new Error("This video call has ended.");
    await sendSignal(callId, signal);
  }, [sendSignal]);

  const flushCandidates = useCallback(async (peer: RTCPeerConnection) => {
    const candidates = pendingCandidatesRef.current.splice(0);
    for (const candidate of candidates) await peer.addIceCandidate(candidate);
  }, []);

  const createPeer = useCallback(async (stream: MediaStream) => {
    const config = await getIceServers();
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
      setCallStatus("connecting");
    };
    const updateConnection = () => {
      if (peer.connectionState === "connected" || peer.iceConnectionState === "connected" || peer.iceConnectionState === "completed") {
        setCallStatus("connected");
      } else if (peer.connectionState === "failed" || peer.iceConnectionState === "failed") {
        releaseMedia("error", "The video connection failed. Check your network or TURN relay and try again.");
      } else if (peer.connectionState === "disconnected" || peer.iceConnectionState === "disconnected") {
        setCallStatus("connecting", "Video connection interrupted. Trying to reconnect…");
      }
    };
    peer.onconnectionstatechange = updateConnection;
    peer.oniceconnectionstatechange = updateConnection;
    return peer;
  }, [getIceServers, releaseMedia, send, setCallStatus]);

  const startMedia = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera and microphone access needs a supported browser and a secure (HTTPS) connection.");
    }
    // Request permission directly from the button action before awaiting network work.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode: "user" } });
    localStreamRef.current = stream;
    setLocalStream(stream);
    await createPeer(stream);
  }, [createPeer]);

  const startVideo = async () => {
    if (!connected || !partnerOnline || !["idle", "declined", "error"].includes(statusRef.current)) return;
    callIdRef.current = crypto.randomUUID();
    offererIndexRef.current = participantIndex;
    setCallStatus("requesting");
    try {
      await startMedia();
      await send({ type: "invite" });
      setCallStatus("waiting");
    } catch (reason) {
      releaseMedia("error", mediaAccessError(reason));
    }
  };

  const acceptVideo = async () => {
    if (statusRef.current !== "incoming" || !callIdRef.current) return;
    setCallStatus("requesting");
    try {
      await startMedia();
      setCallStatus("connecting");
      await send({ type: "accept" });
    } catch (reason) {
      const detail = mediaAccessError(reason);
      try { await send({ type: "decline" }); } catch { /* the other browser may have left */ }
      releaseMedia("error", detail);
    }
  };

  const declineVideo = async () => {
    try { await send({ type: "decline" }); } catch { /* the other browser may have left */ }
    releaseMedia("idle", "Video invite declined. Text chat is still open.");
  };

  const hangup = useCallback((notifyPartner = true) => {
    if (notifyPartner) void send({ type: "hangup" }).catch(() => undefined);
    releaseMedia("idle", "Video ended. Text chat is still open.");
  }, [releaseMedia, send]);

  const receiveSignal = useCallback((callId: string, senderIndex: number, signalValue: unknown) => {
    if ((senderIndex !== 1 && senderIndex !== 2) || senderIndex === participantIndex || !isVideoSignal(signalValue)) return;
    const signal = signalValue;

    if (signal.type === "invite") {
      const current = statusRef.current;
      if (["idle", "declined", "error"].includes(current)) {
        callIdRef.current = callId;
        offererIndexRef.current = senderIndex as 1 | 2;
        setCallStatus("incoming");
        return;
      }
      if (current === "waiting" && participantIndex === 2) {
        releaseMedia("incoming");
        callIdRef.current = callId;
        offererIndexRef.current = senderIndex as 1 | 2;
        setCallStatus("incoming");
        return;
      }
      if (current !== "incoming") void sendSignal(callId, { type: "decline" }).catch(() => undefined);
      return;
    }

    if (callIdRef.current !== callId) return;
    if (signal.type === "decline") {
      releaseMedia("declined");
      return;
    }
    if (signal.type === "hangup") {
      releaseMedia("idle", "The other person ended the video call. Text chat is still open.");
      return;
    }

    void (async () => {
      const peer = peerRef.current;
      if (signal.type === "accept") {
        if (participantIndex !== offererIndexRef.current || !peer || !localStreamRef.current) return;
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        if (peer.localDescription) await send({ type: "offer", description: peer.localDescription.toJSON() });
        setCallStatus("connecting");
      } else if (signal.type === "offer") {
        if (!peer) throw new Error("Accept the video invitation before connecting.");
        await peer.setRemoteDescription(signal.description);
        await flushCandidates(peer);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        if (peer.localDescription) await send({ type: "answer", description: peer.localDescription.toJSON() });
      } else if (signal.type === "answer") {
        if (!peer) return;
        await peer.setRemoteDescription(signal.description);
        await flushCandidates(peer);
      } else if (signal.type === "ice-candidate") {
        if (!peer || !peer.remoteDescription) pendingCandidatesRef.current.push(signal.candidate);
        else await peer.addIceCandidate(signal.candidate);
      }
    })().catch((reason: unknown) => {
      releaseMedia("error", reason instanceof Error ? reason.message : "Video negotiation failed. Please try again.");
    });
  }, [flushCandidates, participantIndex, releaseMedia, send, sendSignal, setCallStatus]);

  useImperativeHandle(ref, () => ({ receiveSignal, hangup }), [receiveSignal, hangup]);

  useEffect(() => {
    if (!partnerOnline && statusRef.current !== "idle") {
      hangup(false);
      setCallStatus("idle", "The other person disconnected. Video ended.");
    }
  }, [hangup, partnerOnline, setCallStatus]);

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
  useEffect(() => () => releaseMedia("idle"), [releaseMedia, conversationId]);

  const inCall = ["waiting", "connecting", "connected"].includes(status);
  const statusText = callStatusText(status, message);

  return <section className="video-chat" aria-label="One-to-one video chat">
    <div className={`video-stage ${remoteStream ? "has-remote-video" : ""}`}>
      {remoteStream
        ? <video ref={remoteVideoRef} className="remote-video" autoPlay playsInline aria-label="Other person’s video" />
        : <div className="video-placeholder">
          {status === "connecting" || status === "requesting" ? <LoaderCircle size={26} className="animate-spin" /> : <Video size={27} />}
          <span>{status === "incoming" ? "Incoming video invitation" : status === "waiting" ? "Waiting for the other person" : status === "connected" ? "Waiting for their camera" : "Video chat"}</span>
        </div>}
      {remoteStream && playbackBlocked && <button type="button" className="video-play-prompt" onClick={() => {
        const video = remoteVideoRef.current;
        if (video) void video.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
      }}>Tap to play video and audio</button>}
      {localStream && <div className="local-video-tile"><video ref={localVideoRef} autoPlay muted playsInline aria-label="Your camera preview" />{!cameraEnabled && <span className="video-tile-off"><CameraOff size={16} /></span>}</div>}
      <span className={`video-live-indicator ${status === "connected" ? "is-live" : ""}`}>{status === "connected" ? "LIVE" : "PRIVATE"}</span>
    </div>
    <div className="video-control-row">
      <div className="video-call-copy"><strong>{status === "incoming" ? "Video invitation" : "1:1 video"}</strong><span role="status">{statusText}</span></div>
      {status === "incoming" ? <div className="video-buttons"><button type="button" className="button button-primary" disabled={!connected || !partnerOnline} onClick={() => void acceptVideo()}><Video size={15} /> Accept</button><button type="button" className="button button-quiet" onClick={() => void declineVideo()}>Decline</button></div>
        : inCall ? <div className="video-buttons"><button type="button" className={`video-control ${micEnabled ? "" : "is-off"}`} aria-label={micEnabled ? "Mute microphone" : "Turn microphone on"} title={micEnabled ? "Mute microphone" : "Turn microphone on"} onClick={() => {
          const next = !micEnabled;
          for (const track of localStreamRef.current?.getAudioTracks() ?? []) track.enabled = next;
          setMicEnabled(next);
        }}>{micEnabled ? <Mic size={16} /> : <MicOff size={16} />}</button><button type="button" className={`video-control ${cameraEnabled ? "" : "is-off"}`} aria-label={cameraEnabled ? "Turn camera off" : "Turn camera on"} title={cameraEnabled ? "Turn camera off" : "Turn camera on"} onClick={() => {
          const next = !cameraEnabled;
          for (const track of localStreamRef.current?.getVideoTracks() ?? []) track.enabled = next;
          setCameraEnabled(next);
        }}>{cameraEnabled ? <Camera size={16} /> : <CameraOff size={16} />}</button><button type="button" className="video-hangup" aria-label="End video call" title="End video call" onClick={() => hangup(true)}><PhoneOff size={16} /></button></div>
        : <button type="button" className="button button-primary video-start" disabled={status === "requesting" || !connected || !partnerOnline} onClick={() => void startVideo()}><Video size={15} /> {status === "requesting" ? "Starting…" : status === "declined" || status === "error" ? "Try video again" : "Start video"}</button>}
    </div>
    <p className="video-privacy-note">Your camera starts only after you choose Start video. Calls are not recorded.</p>
  </section>;
});
