// Direct WebRTC links between versus players, so each sees the others' games live instead of
// every 0.4 s through the server. The server only passes the connection offers along.
// shortcut: STUN only, no TURN relay, so players behind strict NATs fall back to the server's
// slower frames; add a TURN service if many matches end up on the fallback.
import { type Frame, parseFrame } from "./frame";
import type { Signal } from "./rooms";

const ICE: RTCIceServer[] = [
	{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] },
];
/** Longest an offer or answer waits for its network routes before going out anyway. */
const GATHER_MS = 2000;
const MAX_MESSAGE = 64_000;

interface Link {
	pc: RTCPeerConnection;
	channel: RTCDataChannel | null;
	answered: boolean;
}

export interface Peers {
	/** Starts or answers links with everyone in `ids`, using the signals the server passed us. */
	update(ids: string[], signals: Record<string, Signal>): void;
	send(frame: Frame): void;
	/** Whether frames from `id` arrive directly. */
	connected(id: string): boolean;
	close(): void;
}

/** The local description once its routes are gathered (or the wait runs out). */
function gathered(pc: RTCPeerConnection): Promise<string> {
	return new Promise((resolve) => {
		const done = () => resolve(pc.localDescription?.sdp ?? "");
		if (pc.iceGatheringState === "complete") return done();
		const timer = setTimeout(done, GATHER_MS);
		pc.addEventListener("icegatheringstatechange", () => {
			if (pc.iceGatheringState !== "complete") return;
			clearTimeout(timer);
			done();
		});
	});
}

export function createPeers(
	me: string,
	post: (to: string, signal: Signal) => Promise<void>,
	onFrame: (from: string, frame: Frame) => void,
): Peers {
	const links = new Map<string, Link>();

	function listen(link: Link, channel: RTCDataChannel, from: string) {
		link.channel = channel;
		channel.onmessage = (e) => {
			if (typeof e.data !== "string" || e.data.length > MAX_MESSAGE) return;
			try {
				const frame = parseFrame(JSON.parse(e.data));
				if (frame) onFrame(from, frame);
			} catch {
				// not JSON: ignore it like any other malformed frame
			}
		};
	}

	function open(id: string) {
		const link: Link = {
			pc: new RTCPeerConnection({ iceServers: ICE }),
			channel: null,
			answered: false,
		};
		links.set(id, link);
		link.pc.ondatachannel = (e) => listen(link, e.channel, id);
		return link;
	}

	async function offer(id: string) {
		const link = open(id);
		// Frames are replaced 20 times a second, so a lost one isn't worth resending.
		const channel = link.pc.createDataChannel("frames", {
			ordered: false,
			maxRetransmits: 0,
		});
		listen(link, channel, id);
		await link.pc.setLocalDescription(await link.pc.createOffer());
		await post(id, { kind: "offer", sdp: await gathered(link.pc) });
	}

	async function answer(id: string, sdp: string) {
		const link = open(id);
		link.answered = true;
		await link.pc.setRemoteDescription({ type: "offer", sdp });
		await link.pc.setLocalDescription(await link.pc.createAnswer());
		await post(id, { kind: "answer", sdp: await gathered(link.pc) });
	}

	// A failed link just leaves that player on the server's frames.
	const ignore = () => {};

	return {
		update(ids, signals) {
			for (const id of ids) {
				if (id === me) continue;
				const link = links.get(id);
				const signal = signals[id];
				// The player whose id sorts first makes the offer, so two offers never cross.
				if (!link && me < id) offer(id).catch(ignore);
				else if (!link && signal?.kind === "offer")
					answer(id, signal.sdp).catch(ignore);
				else if (link && !link.answered && signal?.kind === "answer") {
					link.answered = true;
					link.pc
						.setRemoteDescription({ type: "answer", sdp: signal.sdp })
						.catch(ignore);
				}
			}
		},
		send(frame) {
			const data = JSON.stringify(frame);
			for (const { channel } of links.values()) {
				// A backed-up link drops frames rather than falling further behind.
				if (
					channel?.readyState !== "open" ||
					channel.bufferedAmount > MAX_MESSAGE
				)
					continue;
				try {
					channel.send(data);
				} catch {
					// closed mid-send: same as a lost frame
				}
			}
		},
		connected: (id) => links.get(id)?.channel?.readyState === "open",
		close() {
			for (const { pc } of links.values()) pc.close();
			links.clear();
		},
	};
}
