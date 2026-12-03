/**
 * Activity read tool: the activities (aftercare, clubs, sports, …) a student
 * may be moved to by a dismissal change of type `activity`. Read-only.
 *
 * Activities are not dismissal locations — SchoolPass keeps them on a separate,
 * per-student list (`GET activity/getactivitiesforstudent`, normalized by
 * `../activities.ts`). The names and descriptions are school-authored
 * third-party text, so the result is fenced like every other untrusted read.
 */

import { UNTRUSTED_DESCRIPTION_SUFFIX, toolAnnotations } from '@chrischall/mcp-utils';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { SchoolPassClient } from '../client.js';
import { resolveStudentId, studentIdArg, type StudentDirectory } from '../students.js';
import { spsUntrustedResult } from '../view.js';
import { schoolMeta } from './hints.js';

/** How to use the list, and what it cannot tell you. */
export const ACTIVITIES_NOTE =
  'To move this student to an activity, pass its id as move_to_id, or its name as activity, to ' +
  'schoolpass_submit_dismissal_change with change_type "activity". The list is per student: another child ' +
  'may have different activities. SchoolPass exposes only the meeting WEEKDAYS and the season span ' +
  '(startDate–endDate), not specific meeting dates — an activity that meets e.g. monthly still lists its ' +
  'weekday — so confirm the exact dates with the parent.';

export function registerActivityTools(
  server: McpServer,
  client: SchoolPassClient,
  students?: StudentDirectory | null,
): void {
  server.registerTool(
    'schoolpass_list_activities',
    {
      description:
        'List the activities (aftercare, clubs, sports, practices) a student can be dismissed to, with ids, ' +
        'meeting weekdays, season span and times — the vocabulary for a change_type "activity" dismissal ' +
        'change. Per student; requires a student id. Specific meeting dates are not available, only weekdays. ' +
        UNTRUSTED_DESCRIPTION_SUFFIX,
      annotations: toolAnnotations({
        title: 'List activities',
        readOnly: true,
        idempotent: true,
        openWorld: true,
      }),
      _meta: schoolMeta('lookup', {
        subject: 'student_id',
        aliases: ['activities', 'clubs', 'aftercare', 'after school care', 'sports', 'practice'],
      }),
      inputSchema: z.object({
        student_id: studentIdArg(students),
      }),
    },
    async ({ student_id }) => {
      const studentId = resolveStudentId(students, student_id);
      const activities = await client.getActivities(studentId);
      return spsUntrustedResult({ studentId, activities, note: ACTIVITIES_NOTE });
    },
  );
}
