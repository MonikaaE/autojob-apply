import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { ProfileView } from './components/ProfileView';
import { SettingsView } from './components/SettingsView';
import { ApplicationDetailModal } from './components/ApplicationDetailModal';
import { PipelineProgressModal } from './components/PipelineProgressModal';
import type { UserProfile, ApplicationLog, PipelineProgress } from '@shared/types';
import { api } from './services/api';

export function App() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'profile' | 'settings'>('dashboard');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [masterCv, setMasterCv] = useState<any>(null);
  const [logs, setLogs] = useState<ApplicationLog[]>([]);
  const [selectedLog, setSelectedLog] = useState<ApplicationLog | null>(null);
  const [pipelineProgress, setPipelineProgress] = useState<PipelineProgress>({
    stage: 'idle',
    message: 'Pipeline ready',
    totalJobs: 0,
    matchedCount: 0,
    appliedCount: 0,
    manualCount: 0,
    skippedCount: 0,
    logs: []
  });
  const [showProgressModal, setShowProgressModal] = useState(false);

  useEffect(() => {
    loadInitialData();
  }, []);

  // Poll progress when running
  useEffect(() => {
    let interval: any;
    if (pipelineProgress.stage !== 'idle' && pipelineProgress.stage !== 'completed' && pipelineProgress.stage !== 'error') {
      interval = setInterval(async () => {
        try {
          const latestProgress = await api.getPipelineProgress();
          setPipelineProgress(latestProgress);
          if (latestProgress.stage === 'completed' || latestProgress.stage === 'error') {
            loadApplications();
          }
        } catch (err) {
          console.error('Error polling pipeline progress:', err);
        }
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [pipelineProgress.stage]);

  const loadInitialData = async () => {
    await Promise.all([loadProfile(), loadApplications()]);
  };

  const loadProfile = async () => {
    try {
      const data = await api.getProfile();
      setProfile(data.profile);
      setMasterCv(data.masterCv);
    } catch (err) {
      console.error('Failed to load profile:', err);
    }
  };

  const loadApplications = async () => {
    try {
      const data = await api.getApplications();
      setLogs(data.logs);
    } catch (err) {
      console.error('Failed to load applications:', err);
    }
  };

  const handleStartApply = async () => {
    setShowProgressModal(true);
    try {
      const res = await api.startPipeline();
      setPipelineProgress(res.progress);
    } catch (err) {
      alert('Failed to start pipeline execution');
    }
  };

  const handleUpdateStatus = async (id: string, status: string, notes?: string) => {
    try {
      await api.updateApplicationStatus(id, status, notes);
      loadApplications();
    } catch (err) {
      alert('Failed to update status');
    }
  };

  if (!profile) {
    return (
      <div className="app-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span>Loading jobs…</span>
      </div>
    );
  }

  return (
    <div className="app-shell">
      
      {/* Top Navigation */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onStartApply={handleStartApply}
        pipelineProgress={pipelineProgress}
        isDryRun={profile.dryRunMode}
      />

      {/* Main Container */}
      <main className="app-main">
        {activeTab === 'dashboard' && (
          <Dashboard
            logs={logs}
            onSelectLog={(log) => setSelectedLog(log)}
            onRefresh={loadApplications}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            profile={profile}
            masterCv={masterCv}
            onProfileUpdated={loadProfile}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            profile={profile}
            onProfileUpdated={loadProfile}
          />
        )}
      </main>

      {/* Application Detail Modal */}
      {selectedLog && (
        <ApplicationDetailModal
          log={selectedLog}
          onClose={() => setSelectedLog(null)}
          onUpdateStatus={handleUpdateStatus}
          onRefresh={loadApplications}
        />
      )}

      {/* Pipeline Execution Progress Modal */}
      {showProgressModal && (
        <PipelineProgressModal
          progress={pipelineProgress}
          onClose={() => setShowProgressModal(false)}
        />
      )}

      {/* Footer */}
      <footer className="site-footer">
        <span>Listings come from the job boards. Dates and employers are theirs.</span>
      </footer>

    </div>
  );
}
export default App;

