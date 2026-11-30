export interface WaitCluster {
  readonly timeMs: number;
  readonly pitches: ReadonlyArray<number>;
}

export class WaitModeMatcher {
  private readonly clusters: ReadonlyArray<WaitCluster>;
  private clusterIndex = 0;
  private satisfiedInCluster = new Set<number>();
  private keyMustReleaseBeforeReuse = new Set<number>();
  private currentlyHeld = new Set<number>();

  constructor(clusters: ReadonlyArray<WaitCluster>) {
    this.clusters = clusters;
  }

  get currentIndex(): number {
    return this.clusterIndex;
  }

  get currentCluster(): WaitCluster | null {
    return this.clusters[this.clusterIndex] ?? null;
  }

  get isCompleted(): boolean {
    return this.clusterIndex >= this.clusters.length;
  }

  reset(atClusterIndex = 0): void {
    this.clusterIndex = Math.max(0, Math.min(atClusterIndex, this.clusters.length));
    this.satisfiedInCluster.clear();
    this.keyMustReleaseBeforeReuse.clear();
  }

  syncToTime(timeMs: number): void {
    let idx = 0;
    while (idx < this.clusters.length && this.clusters[idx]!.timeMs < timeMs - 5) {
      idx++;
    }
    this.reset(idx);
  }

  /**
   * Handles NoteOn with strict unconsumedNoteOn + NoteOff->NoteOn re-articulation semantics.
   * Returns true if the current wait cluster just completed and transport may advance.
   */
  onNoteOn(midi: number): { matched: boolean; clusterCompleted: boolean; wrongKey: boolean } {
    this.currentlyHeld.add(midi);
    const cur = this.currentCluster;
    if (!cur) return { matched: false, clusterCompleted: false, wrongKey: false };

    // Must release and re-press for repeated notes on the same pitch
    if (this.keyMustReleaseBeforeReuse.has(midi)) {
      return { matched: false, clusterCompleted: false, wrongKey: false };
    }

    if (!cur.pitches.includes(midi)) {
      return { matched: false, clusterCompleted: false, wrongKey: true };
    }

    // Prevent infinite score/combo farm on multi-note chords by ignoring re-taps of an already-satisfied pitch
    if (this.satisfiedInCluster.has(midi)) {
      this.keyMustReleaseBeforeReuse.add(midi);
      return { matched: false, clusterCompleted: false, wrongKey: false };
    }

    this.satisfiedInCluster.add(midi);
    this.keyMustReleaseBeforeReuse.add(midi);

    const allSatisfied = cur.pitches.every((p) => this.satisfiedInCluster.has(p));
    if (allSatisfied) {
      this.clusterIndex++;
      this.satisfiedInCluster.clear();
      // Keep held notes in keyMustReleaseBeforeReuse so next cluster requires fresh NoteOff->NoteOn
      return { matched: true, clusterCompleted: true, wrongKey: false };
    }

    return { matched: true, clusterCompleted: false, wrongKey: false };
  }

  onNoteOff(midi: number): void {
    this.currentlyHeld.delete(midi);
    this.keyMustReleaseBeforeReuse.delete(midi);
  }
}
