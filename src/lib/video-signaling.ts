export type VideoSignal =
  | { type: "invite" }
  | { type: "accept" }
  | { type: "decline" }
  | { type: "hangup" }
  | { type: "offer"; description: RTCSessionDescriptionInit }
  | { type: "answer"; description: RTCSessionDescriptionInit }
  | { type: "ice-candidate"; candidate: RTCIceCandidateInit };

export interface IceServerResponse {
  iceServers: RTCIceServer[];
  turnAvailable: boolean;
}
