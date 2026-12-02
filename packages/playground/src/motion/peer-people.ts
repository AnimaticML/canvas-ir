// Everyone else another camera in the room sees, besides its first person: each kept over time by their id in that
// camera, and matched live with the people this camera sees (LivePeople, in packages/motion) once the two cameras are
// calibrated, so each of them gets depth from both cameras too. Before that, it finds who in the other camera this
// camera's first person is (Agreement, in packages/motion), so the two cameras calibrate on one person.
import { Agreement, LivePeople, ViewTrack } from "@canvas-ir/motion";
import type { CameraRig, Frame, Peer, Pinhole, SeenPose, View, Who } from "@canvas-ir/motion";

/** What the other camera saw at one moment: its first person, and when it is. */
interface Moment {
  readonly t: number;
  readonly main: View | null;
}

export class PeerPeople {
  private readonly tracks = new Map<number, ViewTrack>();

  private readonly live = new LivePeople();

  private readonly agreement = new Agreement();

  constructor(private readonly keep: number) {}

  /** Takes the other people in a frame the other camera sent, stamped `at` on the room's clock. */
  receive(at: number, frame: Frame, pinhole: Pinhole): void {
    for (const person of frame.people ?? []) {
      if (person.pose) {
        this.trackFor(person.id).add(at, { ...person.pose, pinhole, hands: person.hands });
      }
    }
    for (const [id, track] of this.tracks) {
      if (track.latest < at - this.keep) {
        this.tracks.delete(id);
      }
    }
  }

  private trackFor(id: number): ViewTrack {
    const known = this.tracks.get(id);
    if (known) {
      return known;
    }
    const track = new ViewTrack(this.keep);
    this.tracks.set(id, track);
    return track;
  }

  /** The other camera's other people at `t`, by their id there. */
  private viewsAt(t: number): Map<number, View> {
    return new Map(
      [...this.tracks].flatMap(([id, track]) => {
        const view = track.at(t);
        return view ? [[id, view] as const] : [];
      }),
    );
  }

  /** Compares this camera's first person with everyone the other camera saw at that moment; gives who they are there. */
  agree(frame: Frame, moment: Moment): Who {
    const theirs = new Map<Who, SeenPose>(this.viewsAt(moment.t));
    if (moment.main) {
      theirs.set("main", moment.main);
    }
    return this.agreement.note(frame.pose, theirs);
  }

  /** The track of whoever in the other camera this camera's first person is: `main` when it is their first person. */
  trackOf(main: ViewTrack): ViewTrack {
    const who = this.agreement.who;
    return who === "main" ? main : (this.tracks.get(who) ?? main);
  }

  /** Each of this frame's other people seen by the other camera too, at its moment: by their id in this camera. */
  see(frame: Frame, pinhole: Pinhole, moment: Moment & { rig: CameraRig }): Map<number, Peer> {
    const theirs = this.viewsAt(moment.t);
    const agreed = this.agreement.who;
    // Whoever this camera's first person is there isn't anyone else here; their first person, then, may be.
    if (agreed !== "main") {
      theirs.delete(agreed);
      if (moment.main) {
        theirs.set(-1, moment.main);
      }
    }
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
    this.agreement.clear();
  }
}
