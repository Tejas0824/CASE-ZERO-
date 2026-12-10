import { useEffect, useState } from 'react';
import { Award, Trophy, Target, Clock, CheckCircle2, Lock } from 'lucide-react';
import { fetchAcademy } from '../lib/api.ts';
import type { AcademyOverviewDTO } from '../types/caseZero.ts';

interface DetectiveAcademyViewProps {
  isAuthenticated: boolean;
  onSignIn: () => void;
}

export function DetectiveAcademyView({
  isAuthenticated,
  onSignIn,
}: DetectiveAcademyViewProps) {
  const [data, setData] = useState<AcademyOverviewDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    fetchAcademy()
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Unable to load Detective Academy.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [isAuthenticated]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 bg-white/5 rounded animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-36 bg-white/5 rounded" />
          <div className="h-36 bg-white/5 rounded" />
          <div className="h-36 bg-white/5 rounded" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="cz-surface p-6 rounded-md text-sm text-[#FF8C97]">
        {error ?? 'Academy data unavailable.'}
      </div>
    );
  }

  const dailyMissions = data.missions.filter((m) => m.period === 'DAILY');
  const weeklyChallenges = data.missions.filter((m) => m.period === 'WEEKLY');

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-white/8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#FFB547] tracking-wider">INVESTIGATOR PROGRESSION</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Detective Academy
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            XP and badges are awarded exclusively for verifiable reports, evidence notes, and confirmed recoveries—never duplicates.
          </p>
        </div>
      </div>

      {/* Investigator Rank Card */}
      <div className="cz-surface p-6 rounded-md">
        {data.profile ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-[#35D6F2]">
                  LEVEL 0{data.profile.rankLevel} — {data.profile.rankTitle}
                </p>
                <h2 className="font-display text-xl font-bold text-[#F4F5F7] mt-1">
                  {data.profile.displayName}
                </h2>
              </div>
              <div className="text-right font-mono">
                <p className="text-2xl font-bold text-[#FFB547] tabular-nums">
                  {data.profile.xp.toLocaleString()} XP
                </p>
                <p className="text-xs text-slate-400 tabular-nums">
                  {data.profile.nextRankXp
                    ? `Next rank at ${data.profile.nextRankXp.toLocaleString()} XP`
                    : 'Maximum Clearance Achieved'}
                </p>
              </div>
            </div>

            <div className="h-2 w-full bg-white/8 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#35D6F2] transition-all duration-300"
                style={{ width: `${data.profile.progressPercent}%` }}
              />
            </div>

            {/* All 6 Rank Tiers */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
              {data.ranks.map((tier) => {
                const reached = data.profile!.xp >= tier.minXp;
                return (
                  <div
                    key={tier.level}
                    className={`p-2.5 rounded border text-xs ${
                      reached
                        ? 'bg-[#141E32] border-[#35D6F2]/40 text-[#F4F5F7]'
                        : 'bg-[#0C101B] border-white/8 text-slate-500'
                    }`}
                  >
                    <p className="font-mono text-[10px] text-slate-400">LEVEL 0{tier.level}</p>
                    <p className="font-semibold mt-0.5 truncate">{tier.title}</p>
                    <p className="font-mono text-[10px] text-[#FFB547] mt-0.5 tabular-nums">
                      {tier.minXp} XP
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#F4F5F7]">
                Sign in to track your Investigator Rank &amp; XP
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Progress from Level 01 Rookie up to Level 06 Elite Investigator through real campus recoveries.
              </p>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] whitespace-nowrap cursor-pointer"
            >
              Sign In with Google
            </button>
          </div>
        )}
      </div>

      {/* Daily Missions & Weekly Challenges */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="cz-surface p-5 rounded-md space-y-3.5">
          <h2 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <Target className="w-4 h-4 text-[#35D6F2]" />
            Daily Missions
          </h2>
          <div className="space-y-3">
            {dailyMissions.map((m) => (
              <div key={m.id} className="p-3.5 rounded bg-[#0C101B] border border-white/8 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#F4F5F7]">{m.title}</span>
                  <span className="font-mono text-[#FFB547] tabular-nums">+{m.xpReward} XP</span>
                </div>
                <p className="text-xs text-slate-400">{m.description}</p>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>
                    Progress: {m.progress} / {m.target}
                  </span>
                  {m.completed && <span className="text-emerald-400">Completed</span>}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="cz-surface p-5 rounded-md space-y-3.5">
          <h2 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#FFB547]" />
            Weekly Challenges
          </h2>
          <div className="space-y-3">
            {weeklyChallenges.map((m) => (
              <div key={m.id} className="p-3.5 rounded bg-[#0C101B] border border-white/8 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#F4F5F7]">{m.title}</span>
                  <span className="font-mono text-[#FFB547] tabular-nums">+{m.xpReward} XP</span>
                </div>
                <p className="text-xs text-slate-400">{m.description}</p>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>
                    Progress: {m.progress} / {m.target}
                  </span>
                  {m.completed && <span className="text-emerald-400">Completed</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Achievements Collection */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#F4F5F7] flex items-center gap-2">
          <Award className="w-4 h-4 text-[#8B6CFF]" />
          Achievement Collection
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.achievements.map((a) => (
            <div
              key={a.code}
              className={`p-4 rounded-md border ${
                a.unlocked
                  ? 'bg-[#121A2C] border-[#8B6CFF]/45'
                  : 'bg-[#0C101B] border-white/8 opacity-80'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-display text-sm font-semibold text-[#F4F5F7]">{a.title}</span>
                {a.unlocked ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{a.description}</p>
              <p className="font-mono text-[11px] text-[#FFB547] mt-2.5 tabular-nums">
                +{a.xpReward} XP {a.unlocked ? '· Unlocked' : '· Locked'}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Leaderboard + Recent XP History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 cz-surface p-5 rounded-md space-y-3">
          <h2 className="font-display text-base font-semibold text-[#F4F5F7]">
            Campus Investigator Leaderboard
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400 font-mono text-[11px]">
                <tr>
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Investigator</th>
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3 text-right">Solved</th>
                  <th className="py-2 text-right">XP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {data.leaderboard.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-3 font-mono text-slate-400 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#F4F5F7]">{row.displayName}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-300">
                      L0{row.rankLevel} · {row.rankTitle}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-emerald-400 tabular-nums">
                      {row.casesSolved}
                    </td>
                    <td className="py-2.5 text-right font-mono text-[#FFB547] font-semibold tabular-nums">
                      {row.xp.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 cz-surface p-5 rounded-md space-y-3">
          <h2 className="font-display text-base font-semibold text-[#F4F5F7] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#35D6F2]" />
            Verified Investigation History
          </h2>
          {data.recentXp.length === 0 ? (
            <p className="text-xs text-slate-400">
              File a case report, annotate the Evidence Wall, or confirm a recovery to build your verified XP ledger.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {data.recentXp.map((x) => (
                <li
                  key={x.id}
                  className="flex items-center justify-between gap-2 pb-2 border-b border-white/6 text-xs"
                >
                  <div>
                    <p className="text-slate-200">{x.reason}</p>
                    <p className="font-mono text-[10px] text-slate-500">
                      {x.createdAt.slice(0, 16).replace('T', ' ')}
                    </p>
                  </div>
                  <span className="font-mono text-[#FFB547] font-semibold tabular-nums shrink-0">
                    +{x.points} XP
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
