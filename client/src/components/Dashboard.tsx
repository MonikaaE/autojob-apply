import React, { useEffect, useMemo, useState } from 'react';
import type { ApplicationLog, JobSource } from '@shared/types';
import { api, type FetchReport, type ListedJob } from '../services/api';

interface DashboardProps {
  logs: ApplicationLog[];
  onSelectLog: (log: ApplicationLog) => void;
  onRefresh: () => void;
}

const BOARDS: JobSource[] = ['LinkedIn', 'Naukrigulf', 'Bayt', 'Indeed', 'Remote DXB'];

export const Dashboard: React.FC<DashboardProps> = ({ logs, onSelectLog, onRefresh }) => {
  const [jobs, setJobs] = useState<ListedJob[]>([]);
  const [report, setReport] = useState<FetchReport | null>(null);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<JobSource | 'All'>('All');
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadJobs = async () => {
    const data = await api.getJobs();
    setJobs(data.jobs);
    setReport(data.report);
  };

  useEffect(() => {
    let cancel = false;
    (async () => {
      setUpdating(true);
      try {
        const data = await api.refreshJobs();
        if (cancel) return;
        setJobs(data.jobs);
        setReport(data.report);
        onRefresh();
      } catch (err: any) {
        if (!cancel) {
          setMessage(err?.response?.data?.error || 'Could not refresh the job boards. Showing the last saved listings.');
          try {
            await loadJobs();
          } catch {
            setJobs([]);
          }
        }
      } finally {
        if (!cancel) {
          setLoading(false);
          setUpdating(false);
        }
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return jobs.filter((job) => {
      const matchesSource = source === 'All' || job.source === source;
      const haystack = `${job.title} ${job.company} ${job.location}`.toLowerCase();
      return matchesSource && (!needle || haystack.includes(needle));
    });
  }, [jobs, query, source]);

  const applyOne = async (job: ListedJob) => {
    setBusyId(job.id);
    setMessage('');
    try {
      await api.autoApplyJob(job.id);
      await loadJobs();
      onRefresh();
      setMessage(`Marked ${job.title} at ${job.company} as applied. The employer listing stays open from the title link.`);
    } catch {
      setMessage('Auto apply did not save for that listing.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="jobs-page">
      <div className="jobs-head">
        <div>
          <h1>Jobs</h1>
          <p>
            {updating ? 'Checking LinkedIn, Naukrigulf, Bayt, Indeed, and Remote DXB.' : `${filtered.length} listings`}
            {report?.at ? ` · updated ${new Date(report.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </p>
        </div>
        <button
          type="button"
          className="text-button"
          onClick={async () => {
            setUpdating(true);
            setMessage('');
            try {
              const data = await api.refreshJobs();
              setJobs(data.jobs);
              setReport(data.report);
              onRefresh();
            } catch {
              setMessage('The refresh did not finish. The list below is unchanged.');
            } finally {
              setUpdating(false);
            }
          }}
          disabled={updating}
        >
          {updating ? 'Updating…' : 'Update listings'}
        </button>
      </div>

      <div className="board-line">
        {BOARDS.map((board) => {
          const listed = jobs.filter((job) => job.source === board).length;
          const problem = listed === 0 ? report?.errors?.[board] : '';
          return (
            <span key={board}>
              {board} {listed}
              {problem ? ` — ${problem}` : ''}
            </span>
          );
        })}
      </div>

      <div className="jobs-tools">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Title or company"
          aria-label="Search listings"
        />
        <div className="source-tabs">
          <button type="button" className={source === 'All' ? 'on' : ''} onClick={() => setSource('All')}>All</button>
          {BOARDS.map((board) => (
            <button key={board} type="button" className={source === board ? 'on' : ''} onClick={() => setSource(board)}>
              {board}
            </button>
          ))}
        </div>
      </div>

      {message && <p className="jobs-note">{message}</p>}

      {loading ? (
        <p className="jobs-note">Loading listings.</p>
      ) : filtered.length === 0 ? (
        <p className="jobs-note">No listings match. Update the boards or clear the search.</p>
      ) : (
        <ul className="job-list">
          {filtered.map((job) => {
            const log = logs.find((item) => item.job?.id === job.id);
            const applied = job.applicationStatus === 'applied';
            return (
              <li key={job.id}>
                <div>
                  <a href={job.url} target="_blank" rel="noreferrer">{job.title}</a>
                  <div className="job-meta">
                    {job.company}
                    <span> · </span>
                    {job.location || 'UAE'}
                    <span> · </span>
                    {job.source}
                    <span> · </span>
                    {formatPosted(job.postedAt)}
                  </div>
                  {job.description && !job.description.startsWith(job.title) && <p>{trimText(job.description, 220)}</p>}
                </div>
                <div className="job-actions">
                  {applied ? (
                    <span className="applied-label">Applied</span>
                  ) : (
                    <button type="button" onClick={() => applyOne(job)} disabled={busyId === job.id}>
                      {busyId === job.id ? 'Saving…' : 'Auto apply'}
                    </button>
                  )}
                  {log && (
                    <button type="button" className="quiet" onClick={() => onSelectLog(log)}>
                      CV
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

function formatPosted(value?: string) {
  if (!value) return 'Date not listed';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function trimText(value: string, max: number) {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
