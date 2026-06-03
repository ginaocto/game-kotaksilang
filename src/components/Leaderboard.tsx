import React, { useState, useEffect } from 'react';
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../utils/firebase';
import { Trophy, Award, Zap, RefreshCw, Smile } from 'lucide-react';
import { motion } from 'motion/react';
import { gameAudio } from '../utils/audio';

export interface LeaderboardEntry {
  playerName: string;
  winsCount: number;
  gamesPlayed: number;
  fastestTime?: number | null;
  updatedAt: string;
}

export default function Leaderboard() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const leaderboardRef = collection(db, 'leaderboard');
    // Only order by winsCount to avoid requiring a composite index
    const q = query(
      leaderboardRef,
      orderBy('winsCount', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: LeaderboardEntry[] = [];
        snapshot.forEach((doc) => {
          list.push(doc.data() as LeaderboardEntry);
        });
        
        // Filter out any entries with invalid fields if any slipped past
        const cleanList = list.filter(
          (item) => item.playerName && typeof item.winsCount === 'number'
        );

        // Sort client-side: winsCount (desc), then fastestTime (asc, null/undefined at the bottom)
        cleanList.sort((a, b) => {
          if (b.winsCount !== a.winsCount) {
            return b.winsCount - a.winsCount;
          }
          const aTime = a.fastestTime !== undefined && a.fastestTime !== null ? a.fastestTime : Infinity;
          const bTime = b.fastestTime !== undefined && b.fastestTime !== null ? b.fastestTime : Infinity;
          return aTime - bTime;
        });
        
        setEntries(cleanList.slice(0, 15));
        setLoading(false);
      },
      (err) => {
        console.error("Leaderboard subscription error: ", err);
        setError("Unable to read scoreboard.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const getWinRate = (wins: number, games: number) => {
    if (!games) return 0;
    return Math.round((wins / games) * 100);
  };

  return (
    <div 
      className="border-4 border-indigo-900 bg-indigo-950/40 backdrop-blur-md rounded-3xl p-6 shadow-xl text-white space-y-4"
      id="leaderboard_card"
    >
      <div className="flex justify-between items-center border-b border-white/10 pb-3">
        <h4 className="font-display text-xl text-yellow-300 flex items-center gap-2">
          <Trophy size={20} className="text-yellow-405 animate-pulse" />
          <span>Global Champions</span>
        </h4>
        <span className="text-[10px] font-mono uppercase font-black text-indigo-300 tracking-widest animate-pulse">
          Live Updates
        </span>
      </div>

      {loading ? (
        <div className="py-8 text-center space-y-3">
          <RefreshCw className="animate-spin text-yellow-405 mx-auto" size={24} />
          <p className="text-xs text-indigo-200 font-extrabold uppercase tracking-wide">Loading scores...</p>
        </div>
      ) : error ? (
        <p className="text-xs text-rose-300 font-semibold text-center py-4">{error}</p>
      ) : entries.length === 0 ? (
        <div className="py-6 text-center text-indigo-200 text-xs font-bold space-y-2">
          <Smile className="mx-auto text-indigo-300" size={20} />
          <p>No champions logged yet!</p>
          <p className="text-[11px] text-indigo-350">Complete a game to claim the #1 spot!</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-indigo-200 uppercase text-[9px] tracking-wider border-b border-indigo-900/30 font-black">
                <th className="py-2 pl-1 w-10">Rank</th>
                <th className="py-2 font-display">Player</th>
                <th className="py-2 text-center w-14">Wins</th>
                <th className="py-2 text-center w-14">Win %</th>
                <th className="py-2 text-right pr-1 w-16">Fastest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-indigo-900/20">
              {entries.map((entry, index) => {
                const rank = index + 1;
                const isTop1 = rank === 1;
                const isTop2 = rank === 2;
                const isTop3 = rank === 3;

                return (
                  <tr 
                    key={entry.playerName} 
                    className={`hover:bg-indigo-900/20 transition-all font-bold ${
                      isTop1 ? 'text-yellow-300' : ''
                    }`}
                  >
                    <td className="py-2.5 pl-1">
                      {isTop1 ? (
                        <span className="inline-flex items-center justify-center w-5 h-5 bg-yellow-405 border border-yellow-300 text-indigo-950 rounded-full font-black text-[10px]">
                          1
                        </span>
                      ) : isTop2 ? (
                        <span className="inline-flex items-center justify-center w-5 h-5 bg-stone-305 border border-stone-200 text-indigo-950 rounded-full font-black text-[10px]">
                          2
                        </span>
                      ) : isTop3 ? (
                        <span className="inline-flex items-center justify-center w-5 h-5 bg-amber-700 border border-amber-550 text-white rounded-full font-black text-[10px]">
                          3
                        </span>
                      ) : (
                        <span className="pl-1.5 text-indigo-300 font-mono text-[10px]">{rank}</span>
                      )}
                    </td>
                    <td className="py-2.5 font-display truncate max-w-[100px]" title={entry.playerName}>
                      {entry.playerName}
                    </td>
                    <td className="py-2.5 text-center font-mono">
                      {entry.winsCount}
                    </td>
                    <td className="py-2.5 text-center font-mono text-indigo-200">
                      {getWinRate(entry.winsCount, entry.gamesPlayed)}%
                    </td>
                    <td className="py-2.5 text-right pr-1 font-mono text-[11px] text-emerald-305">
                      {entry.fastestTime ? (
                        <span className="flex items-center justify-end gap-0.5" title="Fastest target scan duration">
                          <Zap size={10} className="text-yellow-400 fill-yellow-400 shrink-0" />
                          <span>{entry.fastestTime}s</span>
                        </span>
                      ) : (
                        <span className="text-stone-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
