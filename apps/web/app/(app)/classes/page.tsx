'use client';

import { useMemo, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorMessage,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  TableWrap,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { apiFetch, jsonBody } from '@/lib/client';
import { queryString, useApi } from '@/lib/hooks';
import { fullName } from '@/lib/utils';
import type { Paginated, Participant, SchoolClass } from '@/lib/types';

interface ClassForm {
  code: string;
  name: string;
  academicYear: string;
  level: string;
  active: boolean;
}

const EMPTY_CLASS: ClassForm = {
  code: '',
  name: '',
  academicYear: new Date().getFullYear().toString(),
  level: '',
  active: true,
};

export default function ClassesPage() {
  const user = useSession();
  const canManage = user.permissions.includes('classes:manage');

  const [search, setSearch] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(
    () =>
      `/classes${queryString({
        search: search || undefined,
        academicYear: academicYear || undefined,
        active: active || undefined,
        page,
        pageSize: 25,
      })}`,
    [search, academicYear, active, page],
  );

  const classes = useApi<Paginated<SchoolClass>>(path);
  const teachers = useApi<Paginated<Participant>>(
    canManage ? '/participants?type=TEACHER&pageSize=100' : null,
  );

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [detail, setDetail] = useState<SchoolClass | null>(null);

  return (
    <div>
      <PageHeader
        title="Classes"
        description="Class codes are unique. Assign teachers to classes so their attendance scope follows their assignments."
        actions={
          canManage ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              Add class
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Search" htmlFor="c-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                id="c-search"
                className="pl-9"
                placeholder="Code or name"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              />
            </div>
          </Field>
          <Field label="Academic year" htmlFor="c-year">
            <Input
              id="c-year"
              placeholder="2025"
              value={academicYear}
              onChange={(event) => { setAcademicYear(event.target.value); setPage(1); }}
            />
          </Field>
          <Field label="Status" htmlFor="c-active">
            <Select id="c-active" value={active} onChange={(event) => { setActive(event.target.value); setPage(1); }}>
              <option value="">All</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </Field>
        </div>
      </Card>

      {classes.loading ? <Spinner /> : null}
      <ErrorMessage error={classes.error} />

      {classes.data && classes.data.items.length === 0 ? (
        <EmptyState title="No classes found" description="Add a class to start assigning students and teachers." />
      ) : null}

      {classes.data && classes.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Year</Th>
                <Th>Level</Th>
                <Th>Students</Th>
                <Th>Teachers</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classes.data.items.map((schoolClass) => (
                <tr key={schoolClass.id}>
                  <Td className="font-mono text-xs">{schoolClass.code}</Td>
                  <Td className="font-medium text-slate-900">{schoolClass.name}</Td>
                  <Td>{schoolClass.academicYear}</Td>
                  <Td>{schoolClass.level ?? '—'}</Td>
                  <Td>{schoolClass.students?.length ?? 0}</Td>
                  <Td>{schoolClass.teacherAssignments?.length ?? 0}</Td>
                  <Td>
                    <Badge tone={schoolClass.active ? 'green' : 'slate'}>
                      {schoolClass.active ? 'ACTIVE' : 'INACTIVE'}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" onClick={() => setDetail(schoolClass)}>
                        View
                      </Button>
                      {canManage ? (
                        <Button variant="secondary" onClick={() => setEditing(schoolClass)}>
                          Edit
                        </Button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={classes.data.page}
            pageSize={classes.data.pageSize}
            total={classes.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      <ClassFormModal
        open={creating}
        schoolClass={null}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          classes.refresh();
        }}
      />
      <ClassFormModal
        open={Boolean(editing)}
        schoolClass={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          classes.refresh();
        }}
      />
      <ClassDetailModal
        schoolClass={detail}
        teachers={teachers.data?.items ?? []}
        canManage={canManage}
        onClose={() => setDetail(null)}
        onChanged={() => classes.refresh()}
      />
    </div>
  );
}

function ClassFormModal({
  open,
  schoolClass,
  onClose,
  onSaved,
}: {
  open: boolean;
  schoolClass: SchoolClass | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ClassForm>(EMPTY_CLASS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = schoolClass?.id ?? 'new';
  if (open && initialized !== key) {
    setInitialized(key);
    setError(null);
    setForm(
      schoolClass
        ? {
            code: schoolClass.code,
            name: schoolClass.name,
            academicYear: schoolClass.academicYear,
            level: schoolClass.level ?? '',
            active: schoolClass.active,
          }
        : EMPTY_CLASS,
    );
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        academicYear: form.academicYear.trim(),
        level: form.level.trim() || undefined,
        active: form.active,
      };
      if (schoolClass) {
        await apiFetch(`/classes/${schoolClass.id}`, { method: 'PATCH', body: jsonBody(payload) });
      } else {
        await apiFetch('/classes', { method: 'POST', body: jsonBody(payload) });
      }
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      title={schoolClass ? 'Edit class' : 'Add class'}
      description="The class code is unique across the school."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || !form.code.trim() || !form.name.trim()}>
            {saving ? 'Saving…' : schoolClass ? 'Save changes' : 'Create class'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="cf-code">
            <Input
              id="cf-code"
              value={form.code}
              disabled={Boolean(schoolClass)}
              onChange={(event) => setForm({ ...form, code: event.target.value })}
            />
          </Field>
          <Field label="Academic year" htmlFor="cf-year">
            <Input
              id="cf-year"
              value={form.academicYear}
              onChange={(event) => setForm({ ...form, academicYear: event.target.value })}
            />
          </Field>
          <Field label="Name" htmlFor="cf-name">
            <Input
              id="cf-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>
          <Field label="Level" htmlFor="cf-level" hint="optional">
            <Input
              id="cf-level"
              value={form.level}
              onChange={(event) => setForm({ ...form, level: event.target.value })}
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(event) => setForm({ ...form, active: event.target.checked })}
            className="h-4 w-4 rounded border-slate-300"
          />
          Active
        </label>
      </div>
    </Modal>
  );
}

function ClassDetailModal({
  schoolClass,
  teachers,
  canManage,
  onClose,
  onChanged,
}: {
  schoolClass: SchoolClass | null;
  teachers: Participant[];
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const detail = useApi<SchoolClass>(schoolClass ? `/classes/${schoolClass.id}` : null);
  const [teacherId, setTeacherId] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = schoolClass?.id ?? 'none';
  if (schoolClass && initialized !== key) {
    setInitialized(key);
    setTeacherId('');
    setError(null);
  }

  async function assignTeacher() {
    if (!detail.data || !teacherId) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/classes/${detail.data.id}/teachers`, {
        method: 'POST',
        body: jsonBody({ participantId: teacherId }),
      });
      setTeacherId('');
      detail.refresh();
      onChanged();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  async function removeTeacher(participantId: string) {
    if (!detail.data) return;
    setError(null);
    try {
      await apiFetch(`/classes/${detail.data.id}/teachers/${participantId}`, { method: 'DELETE' });
      detail.refresh();
      onChanged();
    } catch (caught) {
      setError(caught);
    }
  }

  const assignedIds = (detail.data?.teacherAssignments ?? []).map((entry) => entry.participant.id);
  const availableTeachers = teachers.filter((teacher) => !assignedIds.includes(teacher.id));

  return (
    <Modal
      open={Boolean(schoolClass)}
      title={detail.data ? `${detail.data.name} (${detail.data.code})` : 'Class details'}
      onClose={onClose}
      wide
    >
      {detail.loading ? <Spinner /> : null}
      <ErrorMessage error={detail.error ?? error} />
      {detail.data ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Academic year</p>
              <p className="text-slate-900">{detail.data.academicYear}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Level</p>
              <p className="text-slate-900">{detail.data.level ?? '—'}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500">Status</p>
              <Badge tone={statusTone(detail.data.active ? 'ACTIVE' : 'INACTIVE')}>
                {detail.data.active ? 'ACTIVE' : 'INACTIVE'}
              </Badge>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Students</h3>
            {detail.data.students && detail.data.students.length > 0 ? (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>School ID</Th>
                    <Th>Name</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.data.students.map((entry) => (
                    <tr key={entry.participant.id}>
                      <Td className="font-mono text-xs">{entry.participant.schoolId}</Td>
                      <Td>{fullName(entry.participant)}</Td>
                      <Td>
                        <Badge tone={statusTone(entry.participant.status)}>
                          {entry.participant.status}
                        </Badge>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            ) : (
              <p className="text-sm text-slate-500">No students in this class.</p>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Teachers</h3>
            {detail.data.teacherAssignments && detail.data.teacherAssignments.length > 0 ? (
              <div className="space-y-2">
                {detail.data.teacherAssignments.map((entry) => (
                  <div
                    key={entry.participant.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-sm"
                  >
                    <span className="text-slate-800">{fullName(entry.participant)}</span>
                    {canManage ? (
                      <Button variant="ghost" onClick={() => removeTeacher(entry.participant.id)}>
                        Remove
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No teachers assigned.</p>
            )}
            {canManage ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Select
                  value={teacherId}
                  onChange={(event) => setTeacherId(event.target.value)}
                  className="max-w-sm"
                  aria-label="Assign a teacher"
                >
                  <option value="">Select a teacher…</option>
                  {availableTeachers.map((teacher) => (
                    <option key={teacher.id} value={teacher.id}>
                      {fullName(teacher)} · {teacher.schoolId}
                    </option>
                  ))}
                </Select>
                <Button onClick={assignTeacher} disabled={saving || !teacherId}>
                  Assign teacher
                </Button>
              </div>
            ) : null}
          </div>

          <Alert tone="info">
            Teachers assigned here can view attendance for this class. Their scope is enforced by the
            server on every request.
          </Alert>
        </div>
      ) : null}
    </Modal>
  );
}
