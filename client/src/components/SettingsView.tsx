import React, { useEffect, useState } from 'react';
import type { ScheduleConfig, UserProfile } from '@shared/types';
import { api } from '../services/api';

interface SettingsViewProps {
  profile: UserProfile;
  onProfileUpdated: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ profile, onProfileUpdated }) => {
  const [schedule, setSchedule] = useState<ScheduleConfig | null>(null);
  const [autoSubmit, setAutoSubmit] = useState(profile.autoSubmitAnswers);
  const [dryRun, setDryRun] = useState(profile.dryRunMode);
  const [apiKey, setApiKey] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    api.getSchedule().then(setSchedule).catch(() => setSchedule(null));
  }, []);

  const handleSaveSettings = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      if (schedule) await api.updateSchedule(schedule);
      await api.updateProfile({ autoSubmitAnswers: autoSubmit, dryRunMode: dryRun });
      setSaveSuccess(true);
      onProfileUpdated();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch {
      alert('Settings were not saved.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="form-page">
      <header className="form-head">
        <div>
          <h1>Settings</h1>
          <p>When AutoApply runs, and whether it only rehearses an application or submits answers.</p>
        </div>
        <div className="form-head-actions">
          {saveSuccess && <span className="form-saved">Saved</span>}
          <button type="button" className="form-save" onClick={handleSaveSettings} disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </header>

      <div className="form-split">
        <section className="form-card">
          <div className="card-title">
            <div>
              <h2>Daily run</h2>
              <p>Asia/Dubai. Find and apply runs on the hour inside this window.</p>
            </div>
            <Switch
              checked={schedule?.enabled ?? true}
              onChange={(enabled) => schedule && setSchedule({ ...schedule, enabled })}
              label="Daily run"
            />
          </div>
          <div className="form-fields">
            <label>
              Starts
              <input
                value={schedule?.windowStart || '05:00'}
                onChange={(e) => schedule && setSchedule({ ...schedule, windowStart: e.target.value })}
              />
            </label>
            <label>
              Ends
              <input
                value={schedule?.windowEnd || '08:00'}
                onChange={(e) => schedule && setSchedule({ ...schedule, windowEnd: e.target.value })}
              />
            </label>
          </div>
          {schedule?.nextRunAt && <p className="next-run">Next run · {schedule.nextRunAt}</p>}
        </section>

        <section className="form-card">
          <h2>Applications</h2>
          <div className="toggle">
            <div>
              <strong>Dry run</strong>
              <span>Find, match, and tailor a CV without submitting the application.</span>
            </div>
            <Switch checked={dryRun} onChange={setDryRun} label="Dry run" />
          </div>
          <div className="toggle">
            <div>
              <strong>Submit written answers</strong>
              <span>When off, answers to custom questions stay for you to review first.</span>
            </div>
            <Switch checked={autoSubmit} onChange={setAutoSubmit} label="Submit written answers" />
          </div>
        </section>
      </div>

      <section className="form-card">
        <h2>Anthropic API key</h2>
        <p>Optional. Leave this empty to keep the built-in matching.</p>
        <label className="stack key-field">
          Key
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-ant-..."
            autoComplete="off"
          />
        </label>
      </section>
    </div>
  );
};

function Switch({
  checked,
  onChange,
  label
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <span className="switch">
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span />
    </span>
  );
}
