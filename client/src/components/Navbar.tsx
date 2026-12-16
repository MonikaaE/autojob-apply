import React, { useEffect, useState } from 'react';
import type { PipelineProgress } from '@shared/types';

interface NavbarProps {
  activeTab: 'dashboard' | 'profile' | 'settings';
  setActiveTab: (tab: 'dashboard' | 'profile' | 'settings') => void;
  onStartApply: () => void;
  pipelineProgress: PipelineProgress;
  isDryRun: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onStartApply,
  pipelineProgress,
  isDryRun
}) => {
  const [dubaiTime, setDubaiTime] = useState('');

  useEffect(() => {
    const updateTime = () => {
      setDubaiTime(new Date().toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Dubai',
        hour: '2-digit',
        minute: '2-digit'
      }));
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  const running = pipelineProgress.stage !== 'idle' && pipelineProgress.stage !== 'completed' && pipelineProgress.stage !== 'error';
  const tabs = [
    { id: 'dashboard' as const, label: 'Jobs' },
    { id: 'profile' as const, label: 'Profile' },
    { id: 'settings' as const, label: 'Settings' }
  ];

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <button type="button" className="brand" onClick={() => setActiveTab('dashboard')}>
          AutoApply
        </button>
        <nav>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? 'on' : ''}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="header-side">
          <span>{isDryRun ? 'Dry run · ' : ''}Dubai {dubaiTime}</span>
          <button type="button" onClick={onStartApply} disabled={running}>
            {running ? 'Finding jobs…' : 'Find and apply'}
          </button>
        </div>
      </div>
    </header>
  );
};
