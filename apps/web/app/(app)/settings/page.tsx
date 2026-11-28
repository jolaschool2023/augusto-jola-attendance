'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useSession } from '@/components/session-context';
import {
  Alert,
  Badge,
  Button,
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
  Tabs,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { apiFetch, jsonBody } from '@/lib/client';
import { queryString, useApi } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';
import type { Paginated, Policy, SettingView, Station } from '@/lib/types';

const POLICY_PARTICIPANT_TYPES = ['STUDENT', 'TEACHER'] as const;
const STATION_STATUSES = ['ACTIVE', 'INACTIVE', 'MAINTENANCE'] as const;

export default function SettingsPage() {
  const user = useSession();
  const canSettings = user.permissions.includes('settings:manage');
  const canPolicies = user.permissions.includes('policies:read');
  const canPolicyManage = user.permissions.includes('policies:manage');
  const canStations = user.permissions.includes('stations:read');
  const canStationManage = user.permissions.includes('stations:manage');

  const tabs = [
    { id: 'settings', label: 'System settings' },
    ...(canPolicies ? [{ id: 'policies', label: 'Attendance policies' }] : []),
    ...(canStations ? [{ id: 'stations', label: 'Stations' }] : []),
  ];

  const [tab, setTab] = useState(tabs[0]?.id ?? 'settings');

  return (
    <div>
      <PageHeader
        title="Settings"
        description="System configuration, attendance policy and station administration. Every change is audited."
      />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'settings' ? <SettingsTab enabled={canSettings} /> : null}
      {tab === 'policies' ? <PoliciesTab canManage={canPolicyManage} /> : null}
      {tab === 'stations' ? <StationsTab canManage={canStationManage} /> : null}
    </div>
  );
}

function SettingsTab({ enabled }: { enabled: boolean }) {
  const settings = useApi<SettingView[]>('/settings');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<string>('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  function startEdit(setting: SettingView) {
    setEditingKey(setting.key);
    setDraft(String(setting.value));
    setReason('');
    setError(null);
  }

  async function save() {
    if (!editingKey) return;
    setSaving(true);
    setError(null);
    const setting = settings.data?.find((entry) => entry.key === editingKey);
    const value = setting?.type === 'boolean' ? draft === 'true' : setting?.type === 'number' ? Number(draft) : draft;
    try {
      await apiFetch(`/settings/${encodeURIComponent(editingKey)}`, {
        method: 'PATCH',
        body: jsonBody({ value, ...(reason ? { reason } : {}) }),
      });
      setEditingKey(null);
      settings.refresh();
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  const biometricEnabled = settings.data?.find((entry) => entry.key === 'biometric.enabled')?.value === true;

  return (
    <div className="space-y-4">
      {biometricEnabled ? (
        <Alert tone="warning" title="Biometric processing is enabled">
          Recognition is active. Templates are encrypted, recognition still requires staff
          confirmation, and manual attendance remains available.
        </Alert>
      ) : (
        <Alert tone="info" title="Biometric processing is disabled">
          This is the safe default. Enable it only after the approval reference, lawful basis,
          DPIA and consent are recorded.
        </Alert>
      )}

      {settings.loading ? <Spinner /> : null}
      <ErrorMessage error={settings.error} />

      {settings.data ? (
        <TableWrap>
          <thead>
            <tr>
              <Th>Setting</Th>
              <Th>Value</Th>
              <Th>Description</Th>
              <Th>Last updated</Th>
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {settings.data.map((setting) => (
              <tr key={setting.key}>
                <Td className="font-mono text-xs text-slate-700">{setting.key}</Td>
                <Td>
                  {editingKey === setting.key ? (
                    <div className="space-y-2">
                      {setting.type === 'boolean' ? (
                        <Select
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          aria-label={`${setting.key} value`}
                        >
                          <option value="false">false</option>
                          <option value="true">true</option>
                        </Select>
                      ) : setting.type === 'number' ? (
                        <Input
                          type="number"
                          step="0.01"
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          aria-label={`${setting.key} value`}
                        />
                      ) : (
                        <Input
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          aria-label={`${setting.key} value`}
                        />
                      )}
                      <Input
                        placeholder="Reason (optional)"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button onClick={save} disabled={saving}>Save</Button>
                        <Button variant="secondary" onClick={() => setEditingKey(null)} disabled={saving}>
                          Cancel
                        </Button>
                      </div>
                      <ErrorMessage error={error} />
                    </div>
                  ) : (
                    <Badge tone={setting.type === 'boolean' ? (setting.value ? 'green' : 'slate') : 'blue'}>
                      {String(setting.value)}
                    </Badge>
                  )}
                </Td>
                <Td className="text-xs text-slate-600">{setting.description}</Td>
                <Td>{formatDateTime(setting.updatedAt)}</Td>
                <Td>
                  {enabled && editingKey !== setting.key ? (
                    <Button variant="secondary" onClick={() => startEdit(setting)}>
                      Edit
                    </Button>
                  ) : null}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : null}

      {!enabled ? (
        <Alert tone="info">You need settings:manage permission to change settings.</Alert>
      ) : null}
    </div>
  );
}

function PoliciesTab({ canManage }: { canManage: boolean }) {
  const [search, setSearch] = useState('');
  const policies = useApi<Policy[]>('/attendance-policies');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Policy | null>(null);

  const filtered = (policies.data ?? []).filter((policy) => {
    if (!search.trim()) return true;
    const needle = search.trim().toLowerCase();
    return (
      policy.code.toLowerCase().includes(needle) ||
      policy.name.toLowerCase().includes(needle)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search policies"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        {canManage ? (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Add policy
          </Button>
        ) : null}
      </div>

      {policies.loading ? <Spinner /> : null}
      <ErrorMessage error={policies.error} />

      {policies.data && filtered.length === 0 ? (
        <EmptyState title="No attendance policies" description="Policies control entry/exit rules, late thresholds and manual registration." />
      ) : null}

      {policies.data && filtered.length > 0 ? (
        <TableWrap>
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Name</Th>
              <Th>Type</Th>
              <Th>Entry</Th>
              <Th>Exit</Th>
              <Th>Manual</Th>
              <Th>Late after</Th>
              <Th>Early exit before</Th>
              <Th>Active</Th>
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((policy) => (
                <tr key={policy.id}>
                  <Td className="font-mono text-xs">{policy.code}</Td>
                  <Td className="font-medium text-slate-900">{policy.name}</Td>
                  <Td>{policy.participantType}</Td>
                  <Td>{policy.requireEntry ? 'Required' : 'Optional'}</Td>
                  <Td>{policy.requireExit ? 'Required' : 'Optional'}</Td>
                  <Td>{policy.requireReasonForManual ? 'Reason' : 'Free'}</Td>
                  <Td>{policy.lateAfterLocal ?? '—'}</Td>
                  <Td>{policy.earlyExitBeforeLocal ?? '—'}</Td>
                  <Td>
                    <Badge tone={policy.active ? 'green' : 'slate'}>
                      {policy.active ? 'ACTIVE' : 'INACTIVE'}
                    </Badge>
                  </Td>
                  <Td>
                    {canManage ? (
                      <Button variant="secondary" onClick={() => setEditing(policy)}>
                        Edit
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
      ) : null}

      <PolicyFormModal
        open={creating}
        policy={null}
        onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); policies.refresh(); }}
      />
      <PolicyFormModal
        open={Boolean(editing)}
        policy={editing}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); policies.refresh(); }}
      />
    </div>
  );
}

interface PolicyFormState {
  code: string;
  name: string;
  participantType: string;
  requireEntry: boolean;
  requireExit: boolean;
  allowMultipleEntries: boolean;
  allowExitWithoutEntry: boolean;
  requireReasonForManual: boolean;
  lateAfterLocal: string;
  earlyExitBeforeLocal: string;
  active: boolean;
  effectiveFrom: string;
  effectiveTo: string;
}

const EMPTY_POLICY: PolicyFormState = {
  code: '',
  name: '',
  participantType: 'STUDENT',
  requireEntry: true,
  requireExit: true,
  allowMultipleEntries: false,
  allowExitWithoutEntry: false,
  requireReasonForManual: true,
  lateAfterLocal: '',
  earlyExitBeforeLocal: '',
  active: true,
  effectiveFrom: '',
  effectiveTo: '',
};

function PolicyFormModal({
  open,
  policy,
  onClose,
  onSaved,
}: {
  open: boolean;
  policy: Policy | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<PolicyFormState>(EMPTY_POLICY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = policy?.id ?? 'new';
  if (open && initialized !== key) {
    setInitialized(key);
    setError(null);
    setForm(
      policy
        ? {
            code: policy.code,
            name: policy.name,
            participantType: policy.participantType,
            requireEntry: policy.requireEntry,
            requireExit: policy.requireExit,
            allowMultipleEntries: policy.allowMultipleEntries,
            allowExitWithoutEntry: policy.allowExitWithoutEntry,
            requireReasonForManual: policy.requireReasonForManual,
            lateAfterLocal: policy.lateAfterLocal ?? '',
            earlyExitBeforeLocal: policy.earlyExitBeforeLocal ?? '',
            active: policy.active,
            effectiveFrom: policy.effectiveFrom ?? '',
            effectiveTo: policy.effectiveTo ?? '',
          }
        : EMPTY_POLICY,
    );
  }

  function update<K extends keyof PolicyFormState>(field: K, value: PolicyFormState[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        requireEntry: form.requireEntry,
        requireExit: form.requireExit,
        allowMultipleEntries: form.allowMultipleEntries,
        allowExitWithoutEntry: form.allowExitWithoutEntry,
        requireReasonForManual: form.requireReasonForManual,
        lateAfterLocal: form.lateAfterLocal || undefined,
        earlyExitBeforeLocal: form.earlyExitBeforeLocal || undefined,
        active: form.active,
        effectiveFrom: form.effectiveFrom || undefined,
        effectiveTo: form.effectiveTo || undefined,
      };
      if (policy) {
        await apiFetch(`/attendance-policies/${policy.id}`, { method: 'PATCH', body: jsonBody(payload) });
      } else {
        await apiFetch('/attendance-policies', {
          method: 'POST',
          body: jsonBody({ ...payload, code: form.code.trim(), participantType: form.participantType }),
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
      title={policy ? 'Edit policy' : 'Add policy'}
      description="Policies are resolved by participant type and effective date. The most recent matching policy applies."
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || !form.name.trim() || (!policy && !form.code.trim())}>
            {saving ? 'Saving…' : policy ? 'Save changes' : 'Create policy'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          {!policy ? (
            <Field label="Code" htmlFor="pf-code">
              <Input id="pf-code" value={form.code} onChange={(event) => update('code', event.target.value)} />
            </Field>
          ) : null}
          <Field label="Name" htmlFor="pf-name">
            <Input id="pf-name" value={form.name} onChange={(event) => update('name', event.target.value)} />
          </Field>
          {!policy ? (
            <Field label="Participant type" htmlFor="pf-type">
              <Select
                id="pf-type"
                value={form.participantType}
                onChange={(event) => update('participantType', event.target.value)}
              >
                {POLICY_PARTICIPANT_TYPES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <Check label="Entry required" checked={form.requireEntry} onChange={(value) => update('requireEntry', value)} />
          <Check label="Exit required" checked={form.requireExit} onChange={(value) => update('requireExit', value)} />
          <Check label="Allow multiple entries" checked={form.allowMultipleEntries} onChange={(value) => update('allowMultipleEntries', value)} />
          <Check label="Allow exit without entry" checked={form.allowExitWithoutEntry} onChange={(value) => update('allowExitWithoutEntry', value)} />
          <Check label="Require reason for manual" checked={form.requireReasonForManual} onChange={(value) => update('requireReasonForManual', value)} />
          <Check label="Active" checked={form.active} onChange={(value) => update('active', value)} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Late after" htmlFor="pf-late" hint="HH:mm">
            <Input id="pf-late" type="time" value={form.lateAfterLocal} onChange={(event) => update('lateAfterLocal', event.target.value)} />
          </Field>
          <Field label="Early exit before" htmlFor="pf-early" hint="HH:mm">
            <Input id="pf-early" type="time" value={form.earlyExitBeforeLocal} onChange={(event) => update('earlyExitBeforeLocal', event.target.value)} />
          </Field>
          <Field label="Effective from" htmlFor="pf-from" hint="optional">
            <Input id="pf-from" type="date" value={form.effectiveFrom} onChange={(event) => update('effectiveFrom', event.target.value)} />
          </Field>
          <Field label="Effective to" htmlFor="pf-to" hint="optional">
            <Input id="pf-to" type="date" value={form.effectiveTo} onChange={(event) => update('effectiveTo', event.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300"
      />
      {label}
    </label>
  );
}

function StationsTab({ canManage }: { canManage: boolean }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const stations = useApi<Paginated<Station>>(
    `/attendance-stations${queryString({
      page,
      pageSize: 50,
      search: search || undefined,
      status: status || undefined,
    })}`,
  );
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Station | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          placeholder="Search stations"
          value={search}
          onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          className="max-w-xs"
        />
        <Select
          value={status}
          onChange={(event) => { setStatus(event.target.value); setPage(1); }}
          className="max-w-[12rem]"
          aria-label="Station status"
        >
          <option value="">All statuses</option>
          {STATION_STATUSES.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </Select>
        {canManage ? (
          <Button onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Add station
          </Button>
        ) : null}
      </div>

      {stations.loading ? <Spinner /> : null}
      <ErrorMessage error={stations.error} />

      {stations.data && stations.data.items.length === 0 ? (
        <EmptyState title="No stations" description="Stations represent physical camera locations." />
      ) : null}

      {stations.data && stations.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Code</Th>
                <Th>Name</Th>
                <Th>Location</Th>
                <Th>Status</Th>
                <Th>Last seen</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stations.data.items.map((station) => (
                <tr key={station.id}>
                  <Td className="font-mono text-xs">{station.code}</Td>
                  <Td className="font-medium text-slate-900">{station.name}</Td>
                  <Td>{station.location ?? '—'}</Td>
                  <Td>
                    <Badge tone={statusTone(station.status)}>{station.status}</Badge>
                  </Td>
                  <Td>{formatDateTime(station.lastSeenAt)}</Td>
                  <Td>
                    {canManage ? (
                      <Button variant="secondary" onClick={() => setEditing(station)}>Edit</Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={stations.data.page}
            pageSize={stations.data.pageSize}
            total={stations.data.total}
            onPage={setPage}
          />
        </>
      ) : null}

      <StationFormModal
        open={creating}
        station={null}
        onClose={() => setCreating(false)}
        onSaved={() => { setCreating(false); stations.refresh(); }}
      />
      <StationFormModal
        open={Boolean(editing)}
        station={editing}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); stations.refresh(); }}
      />
    </div>
  );
}

function StationFormModal({
  open,
  station,
  onClose,
  onSaved,
}: {
  open: boolean;
  station: Station | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [initialized, setInitialized] = useState<string | null>(null);

  const key = station?.id ?? 'new';
  if (open && initialized !== key) {
    setInitialized(key);
    setError(null);
    setCode(station?.code ?? '');
    setName(station?.name ?? '');
    setLocation(station?.location ?? '');
    setStatus(station?.status ?? 'ACTIVE');
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        location: location.trim() || undefined,
        status,
        ...(station ? {} : { code: code.trim() }),
      };
      if (station) {
        await apiFetch(`/attendance-stations/${station.id}`, { method: 'PATCH', body: jsonBody(payload) });
      } else {
        await apiFetch('/attendance-stations', { method: 'POST', body: jsonBody(payload) });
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
      title={station ? 'Edit station' : 'Add station'}
      description="Station codes are unique. Camera stations must be active to accept identification requests."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || !name.trim() || (!station && !code.trim())}>
            {saving ? 'Saving…' : station ? 'Save changes' : 'Create station'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorMessage error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          {!station ? (
            <Field label="Code" htmlFor="sf-code">
              <Input id="sf-code" value={code} onChange={(event) => setCode(event.target.value)} />
            </Field>
          ) : null}
          <Field label="Name" htmlFor="sf-name">
            <Input id="sf-name" value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Location" htmlFor="sf-location" hint="optional">
            <Input id="sf-location" value={location} onChange={(event) => setLocation(event.target.value)} />
          </Field>
          <Field label="Status" htmlFor="sf-status">
            <Select id="sf-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              {STATION_STATUSES.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}
