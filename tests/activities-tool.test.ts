import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNTRUSTED_DESCRIPTION_SUFFIX } from '@chrischall/mcp-utils';
import { createTestHarness, parseToolResult } from '@chrischall/mcp-utils/test';
import type { SchoolPassClient } from '../src/client.js';
import { normalizeActivities, type Activity } from '../src/activities.js';
import { buildStudentDirectory, type StudentDirectory } from '../src/students.js';
import { registerActivityTools } from '../src/tools/activities.js';

function fixture(name: string): Activity[] {
  const raw = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')) as { data: unknown[] };
  return normalizeActivities(raw.data);
}

const ELEVEN = fixture('activities-11.json');
const FOUR = fixture('activities-4.json');

/** Invented students only. */
const directory = (): StudentDirectory =>
  buildStudentDirectory([
    { id: 101, name: 'Ava Example' },
    { id: 202, name: 'Ben Example' },
  ])!;

function fakeClient() {
  const calls: number[] = [];
  const client = {
    schoolCode: 1183,
    async getActivities(studentId: number) {
      calls.push(studentId);
      return studentId === 101 ? ELEVEN : FOUR;
    },
  } as unknown as SchoolPassClient;
  return { client, calls };
}

interface Envelope {
  untrusted_content: boolean;
  note: string;
  data?: { studentId: number; activities: Activity[]; note: string };
  studentId?: number;
  activities?: Activity[];
  [k: string]: unknown;
}

async function harness(students: StudentDirectory | null = null) {
  const { client, calls } = fakeClient();
  const h = await createTestHarness((s) => registerActivityTools(s, client, students));
  return { h, calls };
}

/** The payload inside the untrusted envelope, wherever the envelope puts it. */
function payload(env: Envelope): { studentId: number; activities: Activity[]; note: string } {
  return (env.data ?? env) as never;
}

describe('schoolpass_list_activities', () => {
  it('lists the resolved student’s activities from getActivities', async () => {
    const { h, calls } = await harness(directory());
    const env = parseToolResult<Envelope>(await h.callTool('schoolpass_list_activities', { student_id: 'Ava Example' }));
    await h.close();
    expect(calls).toEqual([101]);
    const out = payload(env);
    expect(out.studentId).toBe(101);
    expect(out.activities).toEqual(ELEVEN);
    expect(out.activities).toHaveLength(11);
  });

  it('accepts a numeric id and answers that student’s own list', async () => {
    const { h, calls } = await harness();
    const env = parseToolResult<Envelope>(await h.callTool('schoolpass_list_activities', { student_id: 202 }));
    await h.close();
    expect(calls).toEqual([202]);
    expect(payload(env).studentId).toBe(202);
    expect(payload(env).activities).toEqual(FOUR);
  });

  it('notes how to use an activity, that the list is per student, and that meeting dates are not exposed', async () => {
    const { h } = await harness();
    const env = parseToolResult<Envelope>(await h.callTool('schoolpass_list_activities', { student_id: 202 }));
    await h.close();
    const note = payload(env).note;
    expect(note).toMatch(/move_to_id/);
    expect(note).toMatch(/schoolpass_submit_dismissal_change/);
    expect(note).toMatch(/change_type "activity"/);
    expect(note).toMatch(/per student/i);
    expect(note).toMatch(/weekdays/i);
    expect(note).toMatch(/confirm/i);
  });

  it('fences the school-authored names as untrusted content', async () => {
    const { h } = await harness();
    const raw = await h.callTool('schoolpass_list_activities', { student_id: 202 });
    const { tools } = await h.client.listTools();
    await h.close();
    const text = (raw.content as { text: string }[])[0]!.text;
    expect(text.startsWith('{"untrusted_content":true,"note":')).toBe(true);
    expect(tools.find((t) => t.name === 'schoolpass_list_activities')?.description).toContain(
      UNTRUSTED_DESCRIPTION_SUFFIX,
    );
  });

  it('is an annotated read-only lookup with activity aliases and the student enum', async () => {
    const { h } = await harness(directory());
    const { tools } = await h.client.listTools();
    await h.close();
    const tool = tools.find((t) => t.name === 'schoolpass_list_activities')! as unknown as {
      annotations: Record<string, unknown>;
      _meta: { mint: Record<string, unknown> };
      inputSchema: { properties: Record<string, { enum?: string[] }> };
    };
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, idempotentHint: true, openWorldHint: true });
    expect(tool._meta.mint).toMatchObject({ domain: 'school', intent: 'lookup', subject: 'student_id' });
    expect(tool._meta.mint['aliases']).toEqual(['activities', 'clubs', 'aftercare', 'after school care', 'sports', 'practice']);
    expect(tool.inputSchema.properties['student_id']!.enum).toEqual(['Ava Example', 'Ben Example']);
  });

  it('refuses an unknown student label without calling SchoolPass', async () => {
    const { h, calls } = await harness(directory());
    const res = await h.callTool('schoolpass_list_activities', { student_id: 'Nobody' });
    await h.close();
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe('schoolpass_list_dismissal_locations', () => {
  it('points activities (aftercare, clubs, sports) at schoolpass_list_activities', async () => {
    const { registerDismissalTools } = await import('../src/tools/dismissal.js');
    const h = await createTestHarness((s) => registerDismissalTools(s, fakeClient().client));
    const { tools } = await h.client.listTools();
    await h.close();
    const description = tools.find((t) => t.name === 'schoolpass_list_dismissal_locations')!.description!;
    expect(description).toMatch(/not dismissal locations/i);
    expect(description).toMatch(/aftercare, clubs, sports/);
    expect(description).toContain('schoolpass_list_activities');
  });
});
