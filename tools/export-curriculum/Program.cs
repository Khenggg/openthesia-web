using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Openthesia.Core.Practice;
using Openthesia.Enums;

const long TicksPerQuarter = 480L;
const long TicksPerEighth = 240L;
const int MinPianoMidi = 21;
const int MaxPianoMidi = 108;

var repoRoot = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", ".."));
var webLessonsDir = Path.Combine(repoRoot, "apps", "web", "public", "lessons");
var sharedGeneratedPath = Path.Combine(repoRoot, "packages", "shared", "src", "official-charts.generated.ts");

Directory.CreateDirectory(webLessonsDir);
Directory.CreateDirectory(Path.GetDirectoryName(sharedGeneratedPath)!);

var sharpNames = new[] { "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" };
var flatNames = new[] { "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B" };
string NoteLabel(int midi, bool usesFlats)
{
    int pc = ((midi % 12) + 12) % 12;
    int oct = (midi / 12) - 1;
    string name = usesFlats ? flatNames[pc] : sharpNames[pc];
    return pc == 0 ? $"{name}{oct}" : name;
}

var catalogIndex = new List<object>();
var officialCharts = new Dictionary<int, object>();

var jsonOpts = new JsonSerializerOptions { WriteIndented = false };
var prettyJsonOpts = new JsonSerializerOptions { WriteIndented = true };

foreach (var lesson in Tier1SongsCatalog.AllLessons)
{
    var compiledSegments = new List<object>();
    var allPrimaryNotes = new List<object>();
    int totalNotes = 0;
    int totalDurationMs = 0;
    int minMidi = 108;
    int maxMidi = 21;

    for (int sIdx = 0; sIdx < lesson.Segments.Count; sIdx++)
    {
        var seg = lesson.Segments[sIdx];
        long ticksPerBeat = seg.ClickSubdivision == Tier1ClickSubdivision.Eighth ? TicksPerEighth : TicksPerQuarter;
        double quarterBpm = seg.ClickSubdivision == Tier1ClickSubdivision.Eighth
            ? Math.Clamp(seg.MetronomeClickBpm * 0.5, 20.0, 260.0)
            : Math.Clamp(seg.MetronomeClickBpm, 20.0, 260.0);
        double msPerTick = 60000.0 / (quarterBpm * TicksPerQuarter);

        bool needsRhythmCountIn = seg.TargetMode == PracticeMode.Rhythm || seg.FollowUpMode == PracticeMode.Rhythm;
        float leadInBeats = seg.PickupBeats > 0f
            ? seg.BeatsPerMeasure + MathF.Max(0f, seg.BeatsPerMeasure - seg.PickupBeats)
            : (needsRhythmCountIn ? seg.BeatsPerMeasure : 0.5f);
        long leadInTicks = (long)Math.Round(leadInBeats * ticksPerBeat);

        var raw = seg.Notes
            .Select(n => new
            {
                Midi = Math.Clamp(n.MidiNote, MinPianoMidi, MaxPianoMidi),
                StartTick = Math.Max(0L, leadInTicks + (long)Math.Round(n.StartBeat * ticksPerBeat)),
                DurationTicks = Math.Max(24L, (long)Math.Round(Math.Max(0.125f, n.DurationBeats) * ticksPerBeat)),
                Gate = Math.Clamp(n.GateRatio, 0.25f, 0.99f),
                n.IsRightHand,
                Finger = Math.Clamp(n.Finger, 1, 5),
                Vel = Math.Clamp(n.Velocity, 1, 127)
            })
            .OrderBy(n => n.StartTick)
            .ThenBy(n => n.Midi)
            .ThenBy(n => n.IsRightHand ? 0 : 1)
            .ToList();

        var seenStartPitch = new HashSet<(long, int)>();
        var sanitized = new List<(int Midi, long StartTick, long EndTick, bool IsRightHand, int Finger, int Vel)>(raw.Count);
        foreach (var cur in raw)
        {
            long st = cur.StartTick;
            while (seenStartPitch.Contains((st, cur.Midi)))
                st += 15;
            seenStartPitch.Add((st, cur.Midi));
            long et = st + Math.Max(20L, (long)Math.Round(cur.DurationTicks * cur.Gate));
            sanitized.Add((cur.Midi, st, et, cur.IsRightHand, cur.Finger, cur.Vel));
        }

        var lastByPitch = new Dictionary<int, int>();
        for (int i = 0; i < sanitized.Count; i++)
        {
            var cur = sanitized[i];
            if (lastByPitch.TryGetValue(cur.Midi, out int prevIdx))
            {
                var prev = sanitized[prevIdx];
                if (prev.EndTick >= cur.StartTick)
                {
                    long trimmed = Math.Max(prev.StartTick + 15L, cur.StartTick - 10L);
                    sanitized[prevIdx] = (prev.Midi, prev.StartTick, trimmed, prev.IsRightHand, prev.Finger, prev.Vel);
                }
            }
            lastByPitch[cur.Midi] = i;
        }

        var notesOut = new List<object>(sanitized.Count);
        long maxEndTick = leadInTicks;
        foreach (var bn in sanitized)
        {
            if (bn.EndTick > maxEndTick) maxEndTick = bn.EndTick;
            if (bn.Midi < minMidi) minMidi = bn.Midi;
            if (bn.Midi > maxMidi) maxMidi = bn.Midi;

            int startMs = (int)Math.Round(bn.StartTick * msPerTick);
            int endMs = Math.Max(startMs + 25, (int)Math.Round(bn.EndTick * msPerTick));
            notesOut.Add(new
            {
                midi = bn.Midi,
                label = NoteLabel(bn.Midi, seg.UsesFlats),
                startMs,
                endMs,
                hand = bn.IsRightHand ? "R" : "L",
                finger = bn.Finger,
                vel = bn.Vel
            });
        }

        // Group Chord Clusters within 40ms window for Wait Mode
        var clusters = new List<object>();
        int idx = 0;
        while (idx < sanitized.Count)
        {
            int anchorMs = (int)Math.Round(sanitized[idx].StartTick * msPerTick);
            var pitches = new SortedSet<int> { sanitized[idx].Midi };
            int j = idx + 1;
            while (j < sanitized.Count)
            {
                int nextMs = (int)Math.Round(sanitized[j].StartTick * msPerTick);
                if (nextMs - anchorMs <= 40)
                {
                    pitches.Add(sanitized[j].Midi);
                    j++;
                }
                else
                {
                    break;
                }
            }
            clusters.Add(new { timeMs = anchorMs, pitches = pitches.ToArray() });
            idx = j;
        }

        var pedalsOut = seg.PedalSpans.Select(p =>
        {
            long dTick = Math.Max(0L, leadInTicks + (long)Math.Round(p.StartBeat * ticksPerBeat));
            long uTick = Math.Max(dTick + 20L, leadInTicks + (long)Math.Round(p.EndBeat * ticksPerBeat));
            if (uTick > maxEndTick) maxEndTick = uTick;
            return new
            {
                startMs = (int)Math.Round(dTick * msPerTick),
                endMs = (int)Math.Round(uTick * msPerTick)
            };
        }).ToList();

        int segDurationMs = (int)Math.Round((maxEndTick + (long)Math.Round(0.75 * (quarterBpm / 60.0) * TicksPerQuarter)) * msPerTick);
        int leadInMs = (int)Math.Round(leadInTicks * msPerTick);

        // First (or final full) segment is canonical Ranked chart for this lesson
        compiledSegments.Add(new
        {
            index = sIdx,
            title = seg.Title,
            focusTip = seg.FocusTip,
            transitionBanner = seg.TransitionBanner,
            keyName = seg.KeyName,
            usesFlats = seg.UsesFlats,
            hands = seg.Hands.ToString(),
            targetMode = seg.TargetMode.ToString(),
            followUpMode = seg.FollowUpMode?.ToString(),
            bpm = Math.Round(quarterBpm, 2),
            clickBpm = Math.Round(seg.MetronomeClickBpm, 2),
            beatsPerMeasure = seg.BeatsPerMeasure,
            beatUnit = seg.BeatUnitDenominator,
            subdivision = seg.ClickSubdivision.ToString(),
            leadInMs,
            durationMs = segDurationMs,
            usesPedal = seg.UsesPedal,
            hideAllLabelsFinal4Bars = seg.HideAllLabelsFinal4Bars,
            notes = notesOut,
            clusters,
            pedals = pedalsOut
        });

        totalNotes += sanitized.Count;
        totalDurationMs += segDurationMs;
        if (sIdx == lesson.Segments.Count - 1)
        {
            foreach (var bn in sanitized)
            {
                allPrimaryNotes.Add(new int[] { (int)Math.Round(bn.StartTick * msPerTick), bn.Midi, bn.Vel });
            }
        }
    }

    var primarySeg = compiledSegments[^1];
    string canonicalJson = JsonSerializer.Serialize(new { lesson = lesson.LessonNumber, notes = allPrimaryNotes }, jsonOpts);
    string chartSha256 = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonicalJson))).ToLowerInvariant();

    var lessonPayload = new
    {
        lessonNumber = lesson.LessonNumber,
        quarter = lesson.Quarter,
        quarterTitle = Tier1SongsCatalog.GetQuarterTitle(lesson.Quarter),
        chapter = lesson.Chapter,
        chapterTitle = Tier1SongsCatalog.GetChapterTitle(lesson.Chapter),
        unit = lesson.Unit,
        unitTitle = Tier1SongsCatalog.GetUnitTitle(lesson.Unit),
        title = lesson.Title,
        focusTip = lesson.FocusTip,
        category = lesson.Category.ToString(),
        keyHandLabel = lesson.KeyHandLabel,
        bpmModeLabel = lesson.BpmModeLabel,
        rangeLabel = lesson.RangeLabel,
        minMidi = minMidi <= maxMidi ? minMidi : 60,
        maxMidi = minMidi <= maxMidi ? maxMidi : 72,
        totalNotes,
        durationMs = totalDurationMs,
        chartSha256,
        segments = compiledSegments
    };

    string lessonFile = Path.Combine(webLessonsDir, $"lesson-{lesson.LessonNumber:D3}.json");
    File.WriteAllText(lessonFile, JsonSerializer.Serialize(lessonPayload, jsonOpts), Encoding.UTF8);

    catalogIndex.Add(new
    {
        lessonNumber = lesson.LessonNumber,
        quarter = lesson.Quarter,
        quarterTitle = Tier1SongsCatalog.GetQuarterTitle(lesson.Quarter),
        chapter = lesson.Chapter,
        chapterTitle = Tier1SongsCatalog.GetChapterTitle(lesson.Chapter),
        unit = lesson.Unit,
        unitTitle = Tier1SongsCatalog.GetUnitTitle(lesson.Unit),
        title = lesson.Title,
        focusTip = lesson.FocusTip,
        category = lesson.Category.ToString(),
        keyHandLabel = lesson.KeyHandLabel,
        bpmModeLabel = lesson.BpmModeLabel,
        rangeLabel = lesson.RangeLabel,
        minMidi = minMidi <= maxMidi ? minMidi : 60,
        maxMidi = minMidi <= maxMidi ? maxMidi : 72,
        totalNotes,
        durationMs = totalDurationMs,
        chartSha256,
        segmentCount = compiledSegments.Count
    });

    officialCharts[lesson.LessonNumber] = new
    {
        chartSha256,
        durationMs = ((dynamic)primarySeg).durationMs,
        notes = allPrimaryNotes
    };
}

File.WriteAllText(
    Path.Combine(webLessonsDir, "index.json"),
    JsonSerializer.Serialize(new { total = catalogIndex.Count, lessons = catalogIndex }, prettyJsonOpts),
    Encoding.UTF8);

var tsSb = new StringBuilder();
tsSb.AppendLine("// AUTO-GENERATED by tools/export-curriculum — DO NOT EDIT");
tsSb.AppendLine("export interface OfficialChartData {");
tsSb.AppendLine("  readonly chartSha256: string;");
tsSb.AppendLine("  readonly durationMs: number;");
tsSb.AppendLine("  readonly notes: ReadonlyArray<readonly [number, number, number]>;");
tsSb.AppendLine("}");
tsSb.Append("export const OFFICIAL_CHARTS: Record<number, OfficialChartData> = ");
tsSb.Append(JsonSerializer.Serialize(officialCharts, jsonOpts));
tsSb.AppendLine(";");
File.WriteAllText(sharedGeneratedPath, tsSb.ToString(), Encoding.UTF8);

Console.WriteLine($"Exported {catalogIndex.Count} lessons to {webLessonsDir} and official charts to {sharedGeneratedPath}");
