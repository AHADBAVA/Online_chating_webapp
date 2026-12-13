export type VideoSignal =
  | { type: "ready" }
  | { type: "hangup" }
  | { type: "offer"; description: RTCSessionDescriptionInit }
  | { type: "answer"; description: RTCSessionDescriptionInit }
  | { type: "ice-candidate"; candidate: RTCIceCandidateInit };

export interface IceServerResponse {
  iceServers: RTCIceServer[];
  turnAvailable: boolean;
}
