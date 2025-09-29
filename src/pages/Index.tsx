import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Crosshair, Camera } from 'lucide-react';
import TikTokHunter from '@/components/TikTokHunter';
import InstagramHunter from '@/components/InstagramHunter';

const Index = () => {
  const [activeSection, setActiveSection] = useState<'tiktok' | 'instagram'>('tiktok');

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      {/* Navigation Header */}
      <div className="bg-white/80 dark:bg-black/80 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 sticky top-0 z-50">
        <div className="max-w-6xl mx-auto p-4">
          <div className="flex items-center justify-center gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-full bg-gradient-to-r from-slate-600 to-slate-700 text-white">
                <Crosshair size={24} />
              </div>
              <h1 className="text-2xl font-bold bg-gradient-to-r from-slate-700 to-slate-900 dark:from-slate-200 dark:to-slate-400 bg-clip-text text-transparent">
                The Hunter
              </h1>
            </div>
            
            <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-1">
              <Button
                variant={activeSection === 'tiktok' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveSection('tiktok')}
                className={`flex items-center gap-2 ${
                  activeSection === 'tiktok' 
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' 
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Crosshair size={16} />
                TikTok
              </Button>
              <Button
                variant={activeSection === 'instagram' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setActiveSection('instagram')}
                className={`flex items-center gap-2 ${
                  activeSection === 'instagram' 
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' 
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                <Camera size={16} />
                Instagram
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="pt-4">
        {activeSection === 'tiktok' ? <TikTokHunter /> : <InstagramHunter />}
      </div>
    </div>
  );
};

export default Index;
