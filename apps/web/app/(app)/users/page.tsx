'use client';

import { useMemo, useState } from 'react';
import { KeyRound, Plus, Search, ShieldCheck } from 'lucide-react';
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
import { formatDateTime, fullName } from '@/lib/utils';
import type { Paginated, Participant, RoleOption } from '@/lib/types';

interface UserView {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED';
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  roles: string[];
  participant: { id: string; firstName: string; lastName: string; schoolId: string } | null;
  createdAt: string;
}

const USER_STATUSES = ['ACTIVE', 'DISABLED', 'LOCKED'] as const;

export default function UsersPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const path = useMemo(
    () =>
      `/users${queryString({
        search: search || undefined,
        status: status || undefined,
        page,
        pageSize: 25,
      })}`,
    [search, status, page],
  );

  const users = useApi<Paginated<UserView>>(path);
  const roles = useApi<RoleOption[]>('/users/roles');
  const teachers = useApi<Paginated<Participant>>('/participants?type=TEACHER&pageSize=100');

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<UserView | null>(null);
  const [roleTarget, setRoleTarget] = useState<UserView | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<UserView | null>(null);

  return (
    <div>
      <PageHeader
        title="Users"
        description="Accounts, roles and password resets. Role changes and resets are audited and force a fresh sign-in."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Add user
          </Button>
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Search" htmlFor="u-search">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                id="u-search"
                className="pl-9"
                placeholder="Name or email"
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              />
            </div>
          </Field>
          <Field label="Status" htmlFor="u-status">
            <Select id="u-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {USER_STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {users.loading ? <Spinner /> : null}
      <ErrorMessage error={users.error} />

      {users.data && users.data.items.length === 0 ? (
        <EmptyState title="No user accounts" description="Create accounts for administrators, staff, teachers and parents." />
      ) : null}

      {users.data && users.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Roles</Th>
                <Th>Linked participant</Th>
                <Th>Status</Th>
                <Th>Last login</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.data.items.map((entry) => (
                <tr key={entry.id}>
                  <Td className="font-medium text-slate-900">
                    {entry.firstName} {entry.lastName}
                    {entry.mustChangePassword ? (
                      <p className="text-xs text-amber-700">Must change password</p>
                    ) : null}
                  </Td>
                  <Td>{entry.email}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {entry.roles.map((role) => (
                        <Badge key={role} tone={role === 'SYSTEM_ADMIN' ? 'purple' : 'slate'}>
                          {role}
                        </Badge>
                      ))}
                    </div>
                  </Td>
                  <Td>{entry.participant ? fullName(entry.participant) : '—'}</Td>
                  <Td>
                    <Badge tone={statusTone(entry.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE')}>
                      {entry.status}
                    </Badge>
                  </Td>
                  <Td>{formatDateTime(entry.lastLoginAt)}</Td>
                  <Td>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button variant="secondary" onClick={() => setEditing(entry)}>
                        Edit
                      </Button>
                      <Button variant="ghost" onClick={() => setRoleTarget(entry)}>
                        <ShieldCheck className="h-4 w-4" />
                        Roles
                      </Button>
                      <Button variant="ghost" onClick={() => setPasswordTarget(entry)}>
                        <KeyRound className="h-4 w-4" />
                        Reset password
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={users.data.page}
            pageSize={users.data.pageSize}
            total={users.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      <UserFormModal
        open={creating}
        user={null}
        roles={roles.data ?? []}
        teachers={teachers.data?.items ?? []}
        onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); users.refresh(); }}
      />
      <UserFormModal
        open={Boolean(editing)}
        user={editing}
        roles={roles.data ?? []}
        teachers={teachers.data?.items ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); users.refresh(); }}
      />
      <RolesModal
        user={roleTarget}
        roles={roles.data ?? []}
        onClose={() => setRoleTarget(null)}
        onSaved={() => { setRoleTarget(null); users.refresh(); }}
      />
      <ResetPasswordModal
        user={passwordTarget}
        onClose={() => setPasswordTarget(null)}
        onSaved={() => setPasswordTarget(null)}
      />
    </div>
  );
}

function UserFormModal({
  open,
  user,
  roles,
  teachers,
  onClose,
  onSaved,
}: {
  open: boolean;
  user: UserView | null;
  roles: RoleOption[];
  teachers: Participant[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [roleCodes, setRoleCodes] = useState<string[]>([]);
  const [participantId, setParticipantId] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = user?.id ?? 'new';
  if (open && initialized !== key) {
    setInitialized(key);
    setError(null);
    setEmail(user?.email ?? '');
    setFirstName(user?.firstName ?? '');
    setLastName(user?.lastName ?? '');
    setPassword('');
    setRoleCodes(user?.roles ?? []);
    setParticipantId(user?.participant?.id ?? '');
    setStatus(user?.status ?? 'ACTIVE');
  }

  function toggleRole(code: string) {
    setRoleCodes((current) =>
      current.includes(code) ? current.filter((entry) => entry !== code) : [...current, code],
    );
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      if (user) {
        await apiFetch(`/users/${user.id}`, {
          method: 'PATCH',
          body: jsonBody({
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            status,
            participantId: participantId || null,
          }),
        });
      } else {
        await apiFetch('/users', {
          method: 'POST',
          body: jsonBody({
            email: email.trim(),
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            password,
            roleCodes,
            participantId: participantId || undefined,
          }),
        });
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
      title={user ? 'Edit user' : 'Add user'}
      description="Passwords must be at least 12 characters with upper, lower and a digit. Accounts can be linked to teacher participants."
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            onClick={submit}
            disabled={
              saving ||
              !firstName.trim() ||
              !lastName.trim() ||
              (!user && (!email.trim() || password.length < 12 || roleCodes.length === 0))
            }
          >
            {saving ? 'Saving…' : user ? 'Save changes' : 'Create user'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name" htmlFor="uf-first">
            <Input id="uf-first" value={firstName} onChange={(event) => setFirstName(event.target.value)} />
          </Field>
          <Field label="Last name" htmlFor="uf-last">
            <Input id="uf-last" value={lastName} onChange={(event) => setLastName(event.target.value)} />
          </Field>
          <Field label="Email" htmlFor="uf-email">
            <Input
              id="uf-email"
              type="email"
              value={email}
              disabled={Boolean(user)}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          {user ? (
            <Field label="Status" htmlFor="uf-status">
              <Select id="uf-status" value={status} onChange={(event) => setStatus(event.target.value)}>
                {USER_STATUSES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Password" htmlFor="uf-password">
              <Input
                id="uf-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          )}
          <Field label="Linked teacher" htmlFor="uf-participant" hint="optional">
            <Select
              id="uf-participant"
              value={participantId}
              onChange={(event) => setParticipantId(event.target.value)}
            >
              <option value="">No linked participant</option>
              {teachers.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {fullName(teacher)} · {teacher.schoolId}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Roles">
          <div className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
            {roles.map((role) => (
              <label key={role.code} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={roleCodes.includes(role.code)}
                  onChange={() => toggleRole(role.code)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {role.code}
                {role.description ? (
                  <span className="text-xs text-slate-400">— {role.description}</span>
                ) : null}
              </label>
            ))}
          </div>
        </Field>
        <Alert tone="info">
          Role changes take effect on the next request. Existing refresh tokens are not revoked by an
          edit; use “Reset password” to force a fresh sign-in.
        </Alert>
      </div>
    </Modal>
  );
}

function RolesModal({
  user,
  roles,
  onClose,
  onSaved,
}: {
  user: UserView | null;
  roles: RoleOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = user?.id ?? 'none';
  if (user && initialized !== key) {
    setInitialized(key);
    setSelected(user.roles);
    setError(null);
  }

  function toggle(code: string) {
    setSelected((current) =>
      current.includes(code) ? current.filter((entry) => entry !== code) : [...current, code],
    );
  }

  async function save() {
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/users/${user.id}/roles`, { method: 'PUT', body: jsonBody({ roleCodes: selected }) });
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(user)}
      title={`Roles — ${user ? `${user.firstName} ${user.lastName}` : ''}`}
      description="Permissions are the union of the selected roles."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} disabled={saving || selected.length === 0}>
            {saving ? 'Saving…' : 'Save roles'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
          {roles.map((role) => (
            <label key={role.code} className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={selected.includes(role.code)}
                onChange={() => toggle(role.code)}
                className="h-4 w-4 rounded border-slate-300"
              />
              {role.code}
            </label>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function ResetPasswordModal({
  user,
  onClose,
  onSaved,
}: {
  user: UserView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit() {
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/users/${user.id}/reset-password`, {
        method: 'POST',
        body: jsonBody({ newPassword: password }),
      });
      setPassword('');
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(user)}
      title={`Reset password — ${user ? `${user.firstName} ${user.lastName}` : ''}`}
      description="The user will be required to change the password at the next sign-in and all refresh tokens are revoked."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || password.length < 12}>
            {saving ? 'Resetting…' : 'Reset password'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <Field label="New password" htmlFor="rp-password">
          <Input
            id="rp-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Alert tone="warning">Share the temporary password through a secure channel. It cannot be recovered.</Alert>
      </div>
    </Modal>
  );
}
