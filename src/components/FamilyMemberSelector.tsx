import React from 'react';
import { Users, Check } from 'lucide-react';
import { useFamilyMembers } from '../hooks/useFamilyData';
import { cn } from '../lib/cn';

interface FamilyMemberSelectorProps {
  selectedMemberId: string | null;
  onSelectMember: (memberId: string | null) => void;
  id?: string;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export const FamilyMemberSelector: React.FC<FamilyMemberSelectorProps> = ({
  selectedMemberId,
  onSelectMember,
  id = 'member-selector',
}) => {
  const { data: members = [], isLoading } = useFamilyMembers();
  const labelId = `${id}-label`;

  if (isLoading) {
    return (
      <div id={id} className="flex items-center justify-center p-4" aria-busy="true">
        <div className="w-5 h-5 border-2 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div id={id}>
      <p id={labelId} className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
        <Users className="w-4 h-4 inline mr-1.5" aria-hidden="true" />
        Asignar a
      </p>

      <div role="radiogroup" aria-labelledby={labelId} className="space-y-2">
        <button
          type="button"
          role="radio"
          aria-checked={selectedMemberId === null}
          onClick={() => onSelectMember(null)}
          className={cn(
            'w-full p-2.5 rounded-xl border-2 transition-all flex items-center gap-3',
            selectedMemberId === null
              ? 'border-primary-500 bg-primary-500/15'
              : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:border-primary-500/40'
          )}
        >
          <div className="w-9 h-9 rounded-full bg-slate-400 dark:bg-slate-600 flex items-center justify-center text-white text-sm font-bold">
            ?
          </div>
          <div className="flex-1 text-left">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Sin asignar</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Evento familiar general</p>
          </div>
          {selectedMemberId === null && <Check className="w-4 h-4 text-primary-500" />}
        </button>

        {members.map((member) => {
          const isSelected = selectedMemberId === member.id;
          return (
            <button
              key={member.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectMember(member.id)}
              className={cn(
                'w-full p-2.5 rounded-xl border-2 transition-all flex items-center gap-3',
                isSelected
                  ? 'border-primary-500 bg-primary-500/15'
                  : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 hover:border-primary-500/40'
              )}
            >
              {member.avatar_url ? (
                <img
                  src={member.avatar_url}
                  alt={member.full_name}
                  className="w-9 h-9 rounded-full object-cover"
                />
              ) : (
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shadow"
                  style={{ backgroundColor: member.color || '#06b6d4' }}
                >
                  {getInitials(member.full_name)}
                </div>
              )}
              <div className="flex-1 text-left min-w-0">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                  {member.full_name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {member.email}
                </p>
              </div>
              {isSelected && <Check className="w-4 h-4 text-primary-500" />}
            </button>
          );
        })}
      </div>

      {members.length === 0 && (
        <p className="text-center p-3 text-slate-500 dark:text-slate-400 text-xs">
          Aún no hay otros miembros en la familia
        </p>
      )}
    </div>
  );
};
