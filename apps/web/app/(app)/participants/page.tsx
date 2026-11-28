'use client';

import { useMemo, useState } from 'react';
import { Plus, Search, Users2 } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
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
  Textarea,
  Th,
  statusTone,
} from '@/components/ui';
import { apiFetch, jsonBody } from '@/lib/client';
import { queryString, useApi } from '@/lib/hooks';
import { fullName } from '@/lib/utils';
import type { ClassSummary, Paginated, Participant, SafeUser } from '@/lib/types';

const PARTICIPANT_STATUSES = ['ACTIVE', 'INACTIVE', 'GRADUATED', 'SUSPENDED', 'TERMINATED'] as const;
const ENROLLMENT_STATUSES = ['ENROLLED', 'TRANSFERRED', 'GRADUATED', 'WITHDRAWN'] as const;
const EMPLOYMENT_STATUSES = ['ACTIVE', 'ON_LEAVE', 'TERMINATED'] as const;

interface ParticipantForm {
  schoolId: string;
  type: 'STUDENT' | 'TEACHER';
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  email: string;
  phone: string;
  status: string;
  notes: string;
  classId: string;
  enrollmentStatus: string;
  admissionDate: string;
  employmentStatus: string;
  hiredAt: string;
  title: string;
  classIds: string[];
}

const EMPTY_FORM: ParticipantForm = {
  schoolId: '',
  type: 'STUDENT',
  firstName: '',
  lastName: '',
  dateOfBirth: '',
  email: '',
  phone: '',
  status: 'ACTIVE',
  notes: '',
  classId: '',
  enrollmentStatus: 'ENROLLED',
  admissionDate: '',
  employmentStatus: 'ACTIVE',
  hiredAt: '',
  title: '',
  classIds: [],
};

export default function ParticipantsPage() {
  const user = useSession();
  const canManage = user.permissions.includes('participants:manage');

  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [classId, setClassId] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(
    () =>
      `/participants${queryString({
        search: search || undefined,
        type: type || undefined,
        status: status || undefined,
        classId: classId || undefined,
        page,
        pageSize: 25,
      })}`,
    [search, type, status, classId, page],
  );

  const participants = useApi<Paginated<Participant>>(path);
  const classes = useApi<Paginated<ClassSummary>>('/classes?pageSize=100');
  const users = useApi<Paginated<SafeUser & { participant: unknown }>>(
    canManage ? '/users?pageSize=100' : null,
  );

  const [editing, setEditing] = useState<Participant | null>(null);
  const [creating, setCreating] = useState(false);
  const [guardianFor, setGuardianFor] = useState<Participant | null>(null);

  const parents = (users.data?.items ?? []).filter((entry) => entry.roles.includes('PARENT'));

  return (
    <div>
      <PageHeader
        title="Participants"
        description="Students and teachers. Access is scoped by role: teachers see their classes, parents see their linked children."
        actions={
          canManage ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" />
              Add participant
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search" htmlFor="p-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                id="p-search"
                className="pl-9"
                placeholder="Name or school ID"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              />
            </div>
          </Field>
          <Field label="Type" htmlFor="p-type">
            <Select id="p-type" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }}>
              <option value="">All types</option>
              <option value="STUDENT">Student</option>
              <option value="TEACHER">Teacher</option>
            </Select>
          </Field>
          <Field label="Status" htmlFor="p-status">
            <Select id="p-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {PARTICIPANT_STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Class" htmlFor="p-class">
            <Select id="p-class" value={classId} onChange={(event) => { setClassId(event.target.value); setPage(1); }}>
              <option value="">All classes</option>
              {(classes.data?.items ?? []).map((schoolClass) => (
                <option key={schoolClass.id} value={schoolClass.id}>
                  {schoolClass.name} ({schoolClass.code})
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {participants.loading ? <Spinner /> : null}
      <ErrorMessage error={participants.error} />

      {participants.data && participants.data.items.length === 0 ? (
        <EmptyState title="No participants found" description="Adjust the filters or add a participant." />
      ) : null}

      {participants.data && participants.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>School ID</Th>
                <Th>Name</Th>
                <Th>Type</Th>
                <Th>Class</Th>
                <Th>Status</Th>
                <Th>Biometric</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {participants.data.items.map((participant) => (
                <tr key={participant.id}>
                  <Td className="font-mono text-xs">{participant.schoolId}</Td>
                  <Td>
                    <p className="font-medium text-slate-900">{fullName(participant)}</p>
                    {participant.email ? <p className="text-xs text-slate-500">{participant.email}</p> : null}
                  </Td>
                  <Td>
                    <Badge tone={participant.type === 'STUDENT' ? 'blue' : 'purple'}>
                      {participant.type}
                    </Badge>
                  </Td>
                  <Td>{participant.studentProfile?.class?.name ?? '—'}</Td>
                  <Td>
                    <Badge tone={statusTone(participant.status)}>{participant.status}</Badge>
                  </Td>
                  <Td>
                    {participant.biometricAuthorization ? (
                      <Badge tone={statusTone(participant.biometricAuthorization.status)}>
                        {participant.biometricAuthorization.status}
                      </Badge>
                    ) : (
                      <span className="text-xs text-slate-500">Not granted</span>
                    )}
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-2">
                      {canManage ? (
                        <>
                          <Button variant="secondary" onClick={() => setEditing(participant)}>
                            Edit
                          </Button>
                          {participant.type === 'STUDENT' ? (
                            <Button variant="ghost" onClick={() => setGuardianFor(participant)}>
                              <Users2 className="h-4 w-4" />
                              Guardians
                            </Button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={participants.data.page}
            pageSize={participants.data.pageSize}
            total={participants.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      <ParticipantFormModal
        open={creating}
        participant={null}
        classes={classes.data?.items ?? []}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          participants.refresh();
        }}
      />

      <ParticipantFormModal
        open={Boolean(editing)}
        participant={editing}
        classes={classes.data?.items ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          participants.refresh();
        }}
      />

      <GuardiansModal
        participant={guardianFor}
        parents={parents}
        onClose={() => setGuardianFor(null)}
        onChanged={() => participants.refresh()}
      />
    </div>
  );
}

function ParticipantFormModal({
  open,
  participant,
  classes,
  onClose,
  onSaved,
}: {
  open: boolean;
  participant: Participant | null;
  classes: ClassSummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ParticipantForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = participant?.id ?? 'new';
  if (open && initialized !== key) {
    setInitialized(key);
    setError(null);
    setForm(
      participant
        ? {
            schoolId: participant.schoolId,
            type: participant.type,
            firstName: participant.firstName,
            lastName: participant.lastName,
            dateOfBirth: participant.dateOfBirth ?? '',
            email: participant.email ?? '',
            phone: participant.phone ?? '',
            status: participant.status,
            notes: participant.notes ?? '',
            classId: participant.studentProfile?.classId ?? '',
            enrollmentStatus: participant.studentProfile?.enrollmentStatus ?? 'ENROLLED',
            admissionDate: '',
            employmentStatus: participant.teacherProfile?.employmentStatus ?? 'ACTIVE',
            hiredAt: '',
            title: participant.teacherProfile?.title ?? '',
            classIds: participant.teacherAssignments?.map((entry) => entry.class.id) ?? [],
          }
        : EMPTY_FORM,
    );
  }

  function update<K extends keyof ParticipantForm>(field: K, value: ParticipantForm[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function toggleClass(classId: string) {
    setForm((current) => ({
      ...current,
      classIds: current.classIds.includes(classId)
        ? current.classIds.filter((id) => id !== classId)
        : [...current.classIds, classId],
    }));
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        schoolId: form.schoolId,
        type: form.type,
        firstName: form.firstName,
        lastName: form.lastName,
        dateOfBirth: form.dateOfBirth || undefined,
        email: form.email || undefined,
        phone: form.phone || undefined,
        status: form.status,
        notes: form.notes || undefined,
        ...(form.type === 'STUDENT'
          ? {
              classId: form.classId || undefined,
              enrollmentStatus: form.enrollmentStatus,
              admissionDate: form.admissionDate || undefined,
            }
          : {
              employmentStatus: form.employmentStatus,
              hiredAt: form.hiredAt || undefined,
              title: form.title || undefined,
              classIds: form.classIds,
            }),
      };

      if (participant) {
        await apiFetch(`/participants/${participant.id}`, {
          method: 'PATCH',
          body: jsonBody({
            firstName: form.firstName,
            lastName: form.lastName,
            dateOfBirth: form.dateOfBirth || undefined,
            email: form.email || undefined,
            phone: form.phone || undefined,
            status: form.status,
            notes: form.notes || undefined,
            ...(form.type === 'STUDENT'
              ? { classId: form.classId || null, enrollmentStatus: form.enrollmentStatus }
              : {
                  employmentStatus: form.employmentStatus,
                  title: form.title || undefined,
                  classIds: form.classIds,
                }),
          }),
        });
      } else {
        await apiFetch('/participants', { method: 'POST', body: jsonBody(payload) });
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
      title={participant ? 'Edit participant' : 'Add participant'}
      description="Participant records drive attendance, class assignment and biometric authorization."
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={saving || !form.firstName || !form.lastName}>
            {saving ? 'Saving…' : participant ? 'Save changes' : 'Create participant'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="School ID" htmlFor="f-schoolId">
            <Input
              id="f-schoolId"
              value={form.schoolId}
              disabled={Boolean(participant)}
              onChange={(event) => update('schoolId', event.target.value)}
            />
          </Field>
          <Field label="Type" htmlFor="f-type">
            <Select
              id="f-type"
              value={form.type}
              disabled={Boolean(participant)}
              onChange={(event) => update('type', event.target.value as 'STUDENT' | 'TEACHER')}
            >
              <option value="STUDENT">Student</option>
              <option value="TEACHER">Teacher</option>
            </Select>
          </Field>
          <Field label="First name" htmlFor="f-first">
            <Input id="f-first" value={form.firstName} onChange={(event) => update('firstName', event.target.value)} />
          </Field>
          <Field label="Last name" htmlFor="f-last">
            <Input id="f-last" value={form.lastName} onChange={(event) => update('lastName', event.target.value)} />
          </Field>
          <Field label="Date of birth" htmlFor="f-dob" hint="optional">
            <Input id="f-dob" type="date" value={form.dateOfBirth} onChange={(event) => update('dateOfBirth', event.target.value)} />
          </Field>
          <Field label="Status" htmlFor="f-status">
            <Select id="f-status" value={form.status} onChange={(event) => update('status', event.target.value)}>
              {PARTICIPANT_STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field label="Email" htmlFor="f-email" hint="optional">
            <Input id="f-email" type="email" value={form.email} onChange={(event) => update('email', event.target.value)} />
          </Field>
          <Field label="Phone" htmlFor="f-phone" hint="optional">
            <Input id="f-phone" value={form.phone} onChange={(event) => update('phone', event.target.value)} />
          </Field>
        </div>

        {form.type === 'STUDENT' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Class" htmlFor="f-class" hint="optional">
              <Select id="f-class" value={form.classId} onChange={(event) => update('classId', event.target.value)}>
                <option value="">No class</option>
                {classes.map((schoolClass) => (
                  <option key={schoolClass.id} value={schoolClass.id}>
                    {schoolClass.name} ({schoolClass.code})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Enrollment status" htmlFor="f-enrollment">
              <Select
                id="f-enrollment"
                value={form.enrollmentStatus}
                onChange={(event) => update('enrollmentStatus', event.target.value)}
              >
                {ENROLLMENT_STATUSES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
            <Field label="Admission date" htmlFor="f-admission" hint="optional">
              <Input
                id="f-admission"
                type="date"
                value={form.admissionDate}
                onChange={(event) => update('admissionDate', event.target.value)}
              />
            </Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Employment status" htmlFor="f-employment">
              <Select
                id="f-employment"
                value={form.employmentStatus}
                onChange={(event) => update('employmentStatus', event.target.value)}
              >
                {EMPLOYMENT_STATUSES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
            <Field label="Title" htmlFor="f-title" hint="optional">
              <Input id="f-title" value={form.title} onChange={(event) => update('title', event.target.value)} />
            </Field>
            <Field label="Hired at" htmlFor="f-hired" hint="optional">
              <Input
                id="f-hired"
                type="date"
                value={form.hiredAt}
                onChange={(event) => update('hiredAt', event.target.value)}
              />
            </Field>
          </div>
        )}

        {form.type === 'TEACHER' ? (
          <Field label="Assigned classes" hint="optional">
            <div className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
              {classes.map((schoolClass) => (
                <label key={schoolClass.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.classIds.includes(schoolClass.id)}
                    onChange={() => toggleClass(schoolClass.id)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  {schoolClass.name} ({schoolClass.code})
                </label>
              ))}
              {classes.length === 0 ? <p className="text-sm text-slate-500">No classes available.</p> : null}
            </div>
          </Field>
        ) : null}

        <Field label="Notes" htmlFor="f-notes" hint="optional">
          <Textarea id="f-notes" value={form.notes} onChange={(event) => update('notes', event.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function GuardiansModal({
  participant,
  parents,
  onClose,
  onChanged,
}: {
  participant: Participant | null;
  parents: Array<{ id: string; email: string; firstName: string; lastName: string }>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [parentUserId, setParentUserId] = useState('');
  const [relationship, setRelationship] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  if (participant && initialized !== participant.id) {
    setInitialized(participant.id);
    setParentUserId('');
    setRelationship('');
    setIsPrimary(true);
    setError(null);
  }

  async function addGuardian() {
    if (!participant || !parentUserId || !relationship.trim()) {
      setError(new Error('Select a parent account and a relationship'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/participants/${participant.id}/guardians`, {
        method: 'POST',
        body: jsonBody({ parentUserId, relationship, isPrimary }),
      });
      setParentUserId('');
      setRelationship('');
      setIsPrimary(true);
      onChanged();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  async function removeGuardian(linkId: string) {
    if (!participant) return;
    setError(null);
    try {
      await apiFetch(`/participants/${participant.id}/guardians/${linkId}`, { method: 'DELETE' });
      onChanged();
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <Modal
      open={Boolean(participant)}
      title={`Guardians — ${participant ? fullName(participant) : ''}`}
      description="Link parent user accounts so parents see only their children."
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Parent account" htmlFor="g-parent">
            <Select id="g-parent" value={parentUserId} onChange={(event) => setParentUserId(event.target.value)}>
              <option value="">Select a parent…</option>
              {parents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {fullName(parent)} · {parent.email}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Relationship" htmlFor="g-relationship">
            <Input
              id="g-relationship"
              value={relationship}
              onChange={(event) => setRelationship(event.target.value)}
              placeholder="Parent / guardian"
            />
          </Field>
          <div className="flex items-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(event) => setIsPrimary(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Primary
            </label>
            <Button onClick={addGuardian} disabled={saving} className="ml-auto">
              Add guardian
            </Button>
          </div>
        </div>

        {participant?.guardianLinks && participant.guardianLinks.length > 0 ? (
          <div className="space-y-2">
            {participant.guardianLinks.map((link) => (
              <div
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {fullName(link.parentUser)} · {link.parentUser.email}
                  </p>
                  <p className="text-xs text-slate-500">
                    {link.relationship} {link.isPrimary ? '· primary' : ''}
                  </p>
                </div>
                <Button variant="danger" onClick={() => removeGuardian(link.id)}>
                  Remove
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-500">No guardian links yet.</p>
        )}
      </div>
    </Modal>
  );
}
