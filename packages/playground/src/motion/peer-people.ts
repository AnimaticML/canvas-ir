// Everyone else another camera in the room sees, besides its first person: each kept over time by their id in that
// camera, and matched live with the people this camera sees (LivePeople, in packages/motion) once the two cameras are
// calibrated, so each of them gets depth from both cameras too.
import { LivePeople, ViewTrack } from "@canvas-ir/motion";
import type { CameraRig, Frame, Peer, Pinhole, View } from "@canvas-ir/motion";

export class PeerPeople {
  private readonly tracks = new Map<number, ViewTrack>();

  private readonly live = new LivePeople();

  constructor(private readonly keep: number) {}

  /** Takes the other people in a frame the other camera sent, stamped `at` on the room's clock. */
  receive(at: number, frame: Frame, pinhole: Pinhole): void {
    for (const person of frame.people ?? []) {
      if (person.pose) {
        this.trackOf(person.id).add(at, { ...person.pose, pinhole, hands: person.hands });
      }
    }
    for (const [id, track] of this.tracks) {
      if (track.latest < at - this.keep) {
        this.tracks.delete(id);
      }
    }
  }

  private trackOf(id: number): ViewTrack {
    const known = this.tracks.get(id);
    if (known) {
      return known;
    }
    const track = new ViewTrack(this.keep);
    this.tracks.set(id, track);
    return track;
  }

  /** Each of this frame's other people seen by the other camera too, at its moment `t`: by their id in this camera. */
  see(frame: Frame, pinhole: Pinhole, moment: { t: number; rig: CameraRig }): Map<number, Peer> {
    const theirs = new Map(
      [...this.tracks].flatMap(([id, track]) => {
        const view = track.at(moment.t);
        return view ? [[id, view] as const] : [];
      }),
    );
    const own = new Map<number, View>(
      (frame.people ?? []).flatMap((person) =>
        person.pose ? [[person.id, { ...person.pose, pinhole, hands: person.hands }] as const] : [],
      ),
    );
    const matched = this.live.match(own, theirs, moment.rig);
    const rig = moment.rig;
    return new Map(
      [...matched].flatMap(([id, them]) => {
        const other = theirs.get(them);
        return other ? [[id, { rig, other }] as const] : [];
      }),
    );
  }

  clear(): void {
    this.tracks.clear();
    this.live.clear();
  }
}
