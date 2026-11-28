'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorMessage,
  Field,
  Input,
  PageHeader,
  Pagination,
  Spinner,
  TableWrap,
  Td,
  Th,
  statusTone,
} from '@/components/ui';
import { queryString, useApi } from '@/lib/hooks';
import { formatDateTime } from '@/lib/utils';
import type { AuditLog, Paginated } from '@/lib/types';

export default function AuditPage() {
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const path = useMemo(
    () =>
      `/audit-logs${queryString({
        action: action || undefined,
        entityType: entityType || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        pageSize: 25,
      })}`,
    [action, entityType, from, to, page],
  );

  const audit = useApi<Paginated<AuditLog>>(path);

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Append-only history of sensitive actions. The API records actor, timestamp, reason and metadata."
      />

      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Action" htmlFor="a-action">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                id="a-action"
                className="pl-9"
                placeholder="For example: BIOMETRIC_ENROLLED"
                value={action}
                onChange={(event) => { setAction(event.target.value); setPage(1); }}
              />
            </div>
          </Field>
          <Field label="Entity type" htmlFor="a-entity">
            <Input
              id="a-entity"
              placeholder="For example: Participant"
              value={entityType}
              onChange={(event) => { setEntityType(event.target.value); setPage(1); }}
            />
          </Field>
          <Field label="From" htmlFor="a-from">
            <Input id="a-from" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
          </Field>
          <Field label="To" htmlFor="a-to">
            <Input id="a-to" type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          </Field>
        </div>
      </Card>

      {audit.loading ? <Spinner /> : null}
      <ErrorMessage error={audit.error} />

      {audit.data && audit.data.items.length === 0 ? (
        <EmptyState title="No audit entries match" description="Sensitive actions appear here with their actor and metadata." />
      ) : null}

      {audit.data && audit.data.items.length > 0 ? (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Timestamp</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Entity</Th>
                <Th>Reason</Th>
                <Th>IP</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audit.data.items.map((entry) => (
                <tr key={entry.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(entry.createdAt)}</Td>
                  <Td>
                    {entry.actor ? (
                      <>
                        <p className="text-slate-900">
                          {entry.actor.firstName} {entry.actor.lastName}
                        </p>
                        <p className="text-xs text-slate-500">{entry.actor.email}</p>
                      </>
                    ) : (
                      'System'
                    )}
                  </Td>
                  <Td>
                    <Badge tone={statusTone(entry.action.includes('DELETE') ? 'REVOKED' : 'slate')}>
                      {entry.action}
                    </Badge>
                  </Td>
                  <Td>
                    {entry.entityType}
                    {entry.entityId ? (
                      <p className="text-xs text-slate-500">{entry.entityId}</p>
                    ) : null}
                  </Td>
                  <Td className="max-w-xs text-xs text-slate-600">{entry.reason ?? '—'}</Td>
                  <Td className="text-xs text-slate-500">{entry.ip ?? '—'}</Td>
                  <Td>
                    {entry.metadata ? (
                      <Button
                        variant="ghost"
                        onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                      >
                        {expanded === entry.id ? 'Hide' : 'Metadata'}
                      </Button>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          {expanded && audit.data.items.find((entry) => entry.id === expanded)?.metadata ? (
            <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-slate-900 p-4 text-xs text-slate-100">
              {JSON.stringify(
                audit.data.items.find((entry) => entry.id === expanded)?.metadata,
                null,
                2,
              )}
            </pre>
          ) : null}
          <Pagination
            page={audit.data.page}
            pageSize={audit.data.pageSize}
            total={audit.data.total}
            onPage={setPage}
          />
        </>
      ) : null}
    </div>
  );
}
