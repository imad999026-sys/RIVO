import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { DailyTaskItem } from '../types/rivo';
import { DailyTasksSheet } from './DailyTasksSheet';

interface TasksScreenProps {
  onBack: () => void;
  onNavigateAction: (action: DailyTaskItem['actionHint']) => void;
  onOpenVipCenter?: () => void;
}

export const TasksScreen: React.FC<TasksScreenProps> = ({
  onBack,
  onNavigateAction,
  onOpenVipCenter,
}) => {
  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#111A28] hover:bg-[#162336] border border-[#24364A] text-xs font-semibold text-[#C7D0DA] hover:text-white inline-flex items-center gap-2 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4 text-[#38B6FF]" />
        <span>Back</span>
      </button>
      <DailyTasksSheet
        open
        inline
        onClose={onBack}
        onNavigateAction={onNavigateAction}
        onOpenVipCenter={onOpenVipCenter}
      />
    </div>
  );
};
