import React, { useState } from 'react';
import type { UserProfile, ParsedCV } from '@shared/types';
import { api } from '../services/api';

interface ProfileViewProps {
  profile: UserProfile;
  masterCv: any;
  onProfileUpdated: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ profile, masterCv, onProfileUpdated }) => {
  const [formData, setFormData] = useState<UserProfile>(profile);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newKeywordInc, setNewKeywordInc] = useState('');
  const [newKeywordExc, setNewKeywordExc] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);

  const parsedCvData: ParsedCV | null = masterCv?.parsedData || null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      await api.uploadMasterCv(file);
      onProfileUpdated();
    } catch {
      alert('The CV could not be read. Try the file again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await api.updateProfile(formData);
      setSaveSuccess(true);
      onProfileUpdated();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch {
      alert('The profile was not saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const addTag = (field: 'targetTitles' | 'keywordsInclude' | 'keywordsExclude', value: string, setter: (next: string) => void) => {
    if (!value.trim()) return;
    setFormData((prev) => ({ ...prev, [field]: [...prev[field], value.trim()] }));
    setter('');
  };

  const removeTag = (field: 'targetTitles' | 'keywordsInclude' | 'keywordsExclude', index: number) => {
    setFormData((prev) => ({ ...prev, [field]: prev[field].filter((_, i) => i !== index) }));
  };

  return (
    <div className="form-page">
      <header className="form-head">
        <div>
          <h1>Profile</h1>
          <p>Your contact details, the roles you want, and the CV used when a listing is tailored.</p>
        </div>
        <div className="form-head-actions">
          {saveSuccess && <span className="form-saved">Saved</span>}
          <button type="button" className="form-save" onClick={handleSaveProfile} disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </header>

      <div className="form-split">
        <section className="form-card">
          <h2>Contact</h2>
          <div className="form-fields">
            <label>
              Full name
              <input value={formData.fullName} onChange={(e) => setFormData({ ...formData, fullName: e.target.value })} />
            </label>
            <label>
              Email
              <input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
            </label>
            <label>
              Phone
              <input value={formData.phone || ''} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
            </label>
            <label>
              LinkedIn
              <input value={formData.linkedinUrl || ''} onChange={(e) => setFormData({ ...formData, linkedinUrl: e.target.value })} />
            </label>
          </div>
        </section>

        <section className="form-card">
          <h2>Roles you want</h2>
          <div className="form-fields">
            <label>
              Seniority
              <select
                value={formData.targetSeniority}
                onChange={(e) => setFormData({ ...formData, targetSeniority: e.target.value as UserProfile['targetSeniority'] })}
              >
                <option value="entry">Entry</option>
                <option value="mid">Mid</option>
                <option value="senior">Senior</option>
                <option value="lead">Lead</option>
                <option value="executive">Executive</option>
              </select>
            </label>
            <label>
              Minimum monthly salary (AED)
              <input
                type="number"
                value={formData.minSalary || ''}
                onChange={(e) => setFormData({ ...formData, minSalary: Number(e.target.value) })}
              />
            </label>
          </div>
          <label className="stack">
            <span className="field-line">
              Match threshold
              <strong>{formData.matchThreshold}%</strong>
            </span>
            <input
              type="range"
              min="50"
              max="95"
              step="5"
              value={formData.matchThreshold}
              onChange={(e) => setFormData({ ...formData, matchThreshold: Number(e.target.value) })}
            />
            <small>Roles under this score are skipped when Find and apply runs.</small>
          </label>
        </section>
      </div>

      <section className="form-card">
        <h2>Search terms</h2>
          <div className="term-grid">
          <TagEditor
            label="Target titles"
            placeholder="Add a title and press Enter"
            value={newTitle}
            onChange={setNewTitle}
            tags={formData.targetTitles}
            onAdd={() => addTag('targetTitles', newTitle, setNewTitle)}
            onRemove={(index) => removeTag('targetTitles', index)}
          />
          <TagEditor
            label="Include"
            placeholder="TypeScript"
            value={newKeywordInc}
            onChange={setNewKeywordInc}
            tags={formData.keywordsInclude}
            onAdd={() => addTag('keywordsInclude', newKeywordInc, setNewKeywordInc)}
            onRemove={(index) => removeTag('keywordsInclude', index)}
          />
          <TagEditor
            label="Exclude"
            placeholder="Unpaid"
            value={newKeywordExc}
            onChange={setNewKeywordExc}
            tags={formData.keywordsExclude}
            onAdd={() => addTag('keywordsExclude', newKeywordExc, setNewKeywordExc)}
            onRemove={(index) => removeTag('keywordsExclude', index)}
          />
        </div>
      </section>

      <section className="form-card">
        <h2>Master CV</h2>
        <div className="cv-layout">
          <div className="cv-side">
            <label className="cv-drop">
              <strong>{isUploading ? 'Reading the file…' : 'Upload CV'}</strong>
              <span>PDF, DOCX, or TXT · up to 10 MB</span>
              <input type="file" accept=".pdf,.docx,.txt" onChange={handleFileUpload} />
            </label>
            {masterCv && <p className="file-name">{masterCv.originalFilename}</p>}
          </div>
          <div className="cv-body">
            {parsedCvData ? (
              <>
                <p className="cv-summary">{parsedCvData.summary}</p>
                <div className="chip-list">
                  {parsedCvData.skills?.map((skill) => (
                    <span key={skill} className="chip">{skill}</span>
                  ))}
                </div>
                {parsedCvData.experience?.length > 0 && (
                  <ul className="role-list">
                    {parsedCvData.experience.map((exp, index) => (
                      <li key={`${exp.company}-${index}`}>
                        <div>
                          <strong>{exp.role}</strong>
                          <span>{exp.company}{exp.location ? ` · ${exp.location}` : ''}</span>
                        </div>
                        <time>{exp.startDate || 'Start'} – {exp.endDate || 'Present'}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="cv-empty">Upload a CV to see the parsed summary, skills, and roles here.</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

function TagEditor({
  label,
  placeholder,
  value,
  onChange,
  tags,
  onAdd,
  onRemove
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  tags: string[];
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  return (
    <label className="stack">
      {label}
      <span className="chip-entry">
        <input
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onAdd();
            }
          }}
        />
        <button type="button" onClick={onAdd}>Add</button>
      </span>
      <span className="chip-list">
        {tags.map((tag, index) => (
          <span key={`${tag}-${index}`} className="chip">
            {tag}
            <button type="button" onClick={() => onRemove(index)} aria-label={`Remove ${tag}`}>×</button>
          </span>
        ))}
      </span>
    </label>
  );
}
