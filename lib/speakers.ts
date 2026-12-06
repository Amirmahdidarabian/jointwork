import type { MeetingRecord } from './types';

export function renameSpeakerAcrossSegments(
  meeting: MeetingRecord,
  speakerKey: string,
  newName: string
): MeetingRecord {
  const cleanName = newName.trim();
  if (!cleanName) return meeting;

  return {
    ...meeting,
    speakerMap: {
      ...meeting.speakerMap,
      [speakerKey]: cleanName,
    },
    transcriptSegments: meeting.transcriptSegments.map((seg) => {
      if (seg.speakerKey === speakerKey && !seg.overriddenIndividually) {
        return { ...seg, speakerName: cleanName };
      }
      return seg;
    }),
  };
}

export const renameSpeakerGroup = renameSpeakerAcrossSegments;

export function overrideSingleSegmentSpeaker(
  meeting: MeetingRecord,
  segmentId: string,
  newName: string
): MeetingRecord {
  const cleanName = newName.trim();
  if (!cleanName) return meeting;

  return {
    ...meeting,
    transcriptSegments: meeting.transcriptSegments.map((seg) =>
      seg.id === segmentId
        ? {
            ...seg,
            speakerName: cleanName,
            overriddenIndividually: true,
          }
        : seg
    ),
  };
}
