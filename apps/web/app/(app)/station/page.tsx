'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  ErrorMessage,
  Field,
  PageHeader,
  Select,
  statusTone,
} from '@/components/ui';
import { apiFetch, jsonBody } from '@/lib/client';
import { useApi } from '@/lib/hooks';
import { fileToBase64, formatDateTime, fullName } from '@/lib/utils';
import type { AttendanceRecord, IdentifyResponse, Paginated, Station } from '@/lib/types';

interface VerifyResult {
  record: AttendanceRecord;
  duplicate: boolean;
}

export default function StationPage() {
  const stations = useApi<Paginated<Station>>('/attendance-stations?pageSize=100');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoRef = useRef<HTMLInputElement | null>(null);

  const [stationId, setStationId] = useState('');
  const [eventType, setEventType] = useState<'ENTRY' | 'EXIT'>('ENTRY');
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoName, setPhotoName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<IdentifyResponse | null>(null);
  const [verified, setVerified] = useState<VerifyResult | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function startCamera() {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch {
      setCameraError(
        'The camera could not be started. Check browser permissions, or use manual attendance instead.',
      );
      setCameraOn(false);
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }

  async function identify() {
    const video = videoRef.current;
    if (!video || !stationId) {
      setError(new Error('Select a station and start the camera first'));
      return;
    }
    if (!video.videoWidth || !video.videoHeight) {
      setError(new Error('The camera is not ready yet'));
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setError(new Error('Unable to capture the camera image'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    await runIdentify(canvas.toDataURL('image/jpeg', 0.9).split(',')[1]);
  }

  async function runIdentify(imageBase64: string) {
    setBusy(true);
    setError(null);
    setResult(null);
    setVerified(null);
    try {
      const response = await apiFetch<IdentifyResponse>('/attendance/identify', {
        method: 'POST',
        body: jsonBody({ stationId, eventType, imageBase64 }),
      });
      setResult(response);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function identifyFromPhoto() {
    const file = photoRef.current?.files?.[0];
    if (!stationId) {
      setError(new Error('Select a station first'));
      return;
    }
    if (!file) {
      setError(new Error('Choose a JPG or PNG photo first'));
      return;
    }
    await runIdentify(await fileToBase64(file));
  }

  async function confirm() {
    if (!result?.verificationToken) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch<VerifyResult>('/attendance/verify', {
        method: 'POST',
        body: jsonBody({ stationId, verificationToken: result.verificationToken }),
      });
      setVerified(response);
      setResult(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Camera station"
        description="Recognition only proposes a candidate. A staff member must confirm before attendance is recorded, and manual attendance is always available."
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Station" htmlFor="station">
              <Select
                id="station"
                value={stationId}
                onChange={(event) => {
                  setStationId(event.target.value);
                  setResult(null);
                  setVerified(null);
                }}
              >
                <option value="">Select an active station…</option>
                {(stations.data?.items ?? []).map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name} ({station.code}) · {station.status}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Action" htmlFor="action">
              <Select
                id="action"
                value={eventType}
                onChange={(event) => setEventType(event.target.value as 'ENTRY' | 'EXIT')}
              >
                <option value="ENTRY">ENTRY</option>
                <option value="EXIT">EXIT</option>
              </Select>
            </Field>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
            <video
              ref={videoRef}
              playsInline
              muted
              className="aspect-video w-full object-cover"
              aria-label="Camera preview"
            />
          </div>

          {cameraError ? (
            <div className="mt-3">
              <Alert tone="warning">{cameraError}</Alert>
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {!cameraOn ? (
              <Button onClick={startCamera}>
                <Camera className="h-4 w-4" />
                Start camera
              </Button>
            ) : (
              <Button variant="secondary" onClick={stopCamera}>
                <CameraOff className="h-4 w-4" />
                Stop camera
              </Button>
            )}
            <Button onClick={identify} disabled={!cameraOn || !stationId || busy}>
              <RefreshCw className="h-4 w-4" />
              {busy ? 'Processing…' : 'Capture and identify'}
            </Button>
            <Link
              href="/attendance"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Use manual attendance
            </Link>
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 p-4">
            <p className="text-sm font-medium text-slate-800">Upload a photo instead</p>
            <p className="mt-1 text-xs text-slate-500">
              Use a front-facing JPG or PNG when the camera is unavailable or the capture was
              unclear. The photo is used only for this identification and is not stored.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                ref={photoRef}
                type="file"
                accept="image/jpeg,image/png"
                onChange={(event) => setPhotoName(event.target.files?.[0]?.name ?? '')}
                className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 file:text-sm file:text-slate-700 hover:file:bg-slate-50 sm:w-auto"
              />
              <Button variant="secondary" onClick={identifyFromPhoto} disabled={!stationId || busy}>
                <Upload className="h-4 w-4" />
                {busy ? 'Processing…' : 'Identify from photo'}
              </Button>
            </div>
            {photoName ? <p className="mt-2 text-xs text-slate-500">Selected: {photoName}</p> : null}
          </div>

          <div className="mt-4">
            <ErrorMessage error={error} />
          </div>

          {result ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-slate-700">Result:</span>
                <Badge tone={statusTone(result.decision)}>{result.decision}</Badge>
                {typeof result.score === 'number' ? (
                  <span className="text-xs text-slate-500">score {result.score.toFixed(4)}</span>
                ) : null}
              </div>
              <Alert tone={result.requiresConfirmation ? 'warning' : 'info'}>{result.message}</Alert>

              {result.candidate && result.verificationToken ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                    Candidate — confirmation required
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {fullName(result.candidate)}
                  </p>
                  <p className="text-sm text-slate-600">
                    {result.candidate.schoolId}
                    {result.candidate.className ? ` · ${result.candidate.className}` : ''}
                  </p>
                  <p className="mt-2 text-xs text-amber-800">
                    The confirmation link expires in {result.expiresIn ?? 120} seconds. No
                    attendance has been recorded yet.
                  </p>
                  <Button className="mt-3" onClick={confirm} disabled={busy}>
                    <CheckCircle2 className="h-4 w-4" />
                    {busy ? 'Confirming…' : `Confirm ${eventType.toLowerCase()} for this candidate`}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {verified ? (
            <div className="mt-4">
              <Alert
                tone={verified.duplicate ? 'warning' : 'success'}
                title={verified.duplicate ? 'Attendance already recorded' : 'Attendance recorded'}
              >
                {verified.duplicate
                  ? 'A matching event already existed. The original record was returned unchanged.'
                  : `${fullName(verified.record.participant)} · ${verified.record.eventType} · ${verified.record.status}`}
                <span className="mt-1 block text-xs">
                  {formatDateTime(verified.record.occurredAt)}
                </span>
              </Alert>
            </div>
          ) : null}
        </Card>

        <div className="space-y-4">
          <Card>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <h2 className="text-sm font-semibold text-slate-900">Safeguards</h2>
            </div>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li>Recognition never creates attendance automatically.</li>
              <li>Uncertain, low-quality or multiple-face results record nothing.</li>
              <li>Every confirmation is checked against attendance policy and duplicates.</li>
              <li>Biometric templates never leave the server.</li>
              <li>Manual attendance is available when the camera or biometric gate is unavailable.</li>
            </ul>
          </Card>
          <Card>
            <h2 className="text-sm font-semibold text-slate-900">Biometric gate</h2>
            <p className="mt-2 text-sm text-slate-600">
              The global gate is enabled by project owner decision. Identification still requires an
              active, consented authorization for the participant and an enrolled template. If the
              gate or authorization is disabled, the identify endpoint returns a neutral result and
              records nothing.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
