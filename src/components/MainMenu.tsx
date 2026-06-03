import React, { useState, useEffect } from 'react';
import { GameConfig, GameMode, BotDifficulty, TargetRule } from '../types';
import { User, Cpu, Sparkles, Volume2, VolumeX, HelpCircle, ArrowRight, Table, Share2, Copy, Check, Globe } from 'lucide-react';
import { motion } from 'motion/react';
import { gameAudio } from '../utils/audio';
import { db, handleFirestoreError, OperationType } from '../utils/firebase';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import Leaderboard from './Leaderboard';

interface MainMenuProps {
  onStart: (config: GameConfig) => void;
}

export default function MainMenu({ onStart }: MainMenuProps) {
  const [mode, setMode] = useState<GameMode>('VS_BOT');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('MEDIUM');
  const [targetRule, setTargetRule] = useState<TargetRule>('AUTO');
  const [gridSize, setGridSize] = useState<number>(5);
  const [player1Name, setPlayer1Name] = useState<string>('Player 1');
  const [player2Name, setPlayer2Name] = useState<string>('Player 2');
  const [shuffleEveryRound, setShuffleEveryRound] = useState<boolean>(false);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(gameAudio.getMuteState());
  const [copied, setCopied] = useState<boolean>(false);

  // Online multiplayer lobby states
  const [loadingRoom, setLoadingRoom] = useState<boolean>(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [onlineRoomData, setOnlineRoomData] = useState<any | null>(null);

  // Load online room if present in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomId = params.get('room');
    if (roomId) {
      setLoadingRoom(true);
      const docRef = doc(db, 'rooms', roomId);
      getDoc(docRef)
        .then((snapshot) => {
          if (snapshot.exists()) {
            const data = snapshot.data();
            setOnlineRoomData(data);
            setMode('ONLINE');
            setGridSize(data.gridSize || 5);
            setTargetRule(data.targetRule || 'AUTO');
            setShuffleEveryRound(data.shuffleEveryRound || false);
            setPlayer1Name(data.p1State?.name || 'Player 1');
            setPlayer2Name('Player 2');
          } else {
            setRoomError("Game room not found or has expired.");
          }
        })
        .catch((err) => {
          setRoomError("Failed to retrieve online room data.");
          console.error(err);
        })
        .finally(() => {
          setLoadingRoom(false);
        });
    }
  }, []);

  const handleCopyLink = (e: React.MouseEvent) => {
    e.preventDefault();
    let url = typeof window !== 'undefined' ? window.location.href : '';
    if (url.includes('ais-dev-')) {
      url = url.replace('ais-dev-', 'ais-pre-');
    }
    
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url)
        .then(() => {
          setCopied(true);
          gameAudio.playSuccess();
          setTimeout(() => setCopied(false), 2200);
        })
        .catch(() => fallbackCopy(url));
    } else {
      fallbackCopy(url);
    }
  };

  const fallbackCopy = (text: string) => {
    let finalUrl = text;
    if (finalUrl.includes('ais-dev-')) {
      finalUrl = finalUrl.replace('ais-dev-', 'ais-pre-');
    }
    try {
      const textArea = document.createElement("textarea");
      textArea.value = finalUrl;
      textArea.style.position = "fixed";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      
      setCopied(true);
      gameAudio.playSuccess();
      setTimeout(() => setCopied(false), 2200);
    } catch (err) {
      alert("Please copy the link directly: " + finalUrl);
    }
  };

  const handleToggleMute = () => {
    const isMuted = gameAudio.toggleMute();
    setMuted(isMuted);
    gameAudio.playMark();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    gameAudio.playWhistle();

    if (mode === 'ONLINE') {
      const params = new URLSearchParams(window.location.search);
      const hostRoomId = params.get('room');

      if (hostRoomId && onlineRoomData) {
        // Flow Joining: update guest parameters in firestore
        const nextP2Name = player2Name.trim() || 'Player 2';
        const docRef = doc(db, 'rooms', hostRoomId);
        try {
          await updateDoc(docRef, {
            'p2State.name': nextP2Name,
            playersCount: 2,
            p2Active: true,
            recentAction: 'join',
            updatedAt: new Date().toISOString()
          });
          onStart({
            player1Name: player1Name,
            player2Name: nextP2Name,
            mode: 'ONLINE',
            botDifficulty: 'MEDIUM',
            targetRule: onlineRoomData.targetRule,
            gridSize: onlineRoomData.gridSize,
            shuffleEveryRound: onlineRoomData.shuffleEveryRound,
            onlineRoomId: hostRoomId,
            onlinePlayerRole: 'P2'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `rooms/${hostRoomId}`);
        }
      } else {
        // Flow Hosting: create pristine room matching requested grid
        const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
        const nextP1Name = player1Name.trim() || 'Player 1';
        const cellsCount = gridSize * gridSize;

        // Generate static grid numbers on host
        const lettersList = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
        const numsList = Array.from({ length: 50 }, (_, i) => i + 1);
        const combinedList: (string | number)[] = [...lettersList, ...numsList];
        for (let i = combinedList.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [combinedList[i], combinedList[j]] = [combinedList[j], combinedList[i]];
        }
        const initialNumbers = combinedList.slice(0, 70);

        const initialRoom = {
          id: roomId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          gridSize: gridSize,
          shuffleEveryRound: shuffleEveryRound,
          targetRule: targetRule,
          roundNumber: 1,
          activeHunter: 'P1',
          internalState: 'READY_TO_START',
          boardNumbers: initialNumbers,
          usedNumbers: [],
          targetNumber: null,
          secondsElapsed: 0,
          wrongClicksCount: 0,
          p1MarkedThisRound: 0,
          p2MarkedThisRound: 0,
          winnerName: '',
          p1State: {
            name: nextP1Name,
            grid: Array(cellsCount).fill(false)
          },
          p2State: {
            name: 'Waiting for opponent...',
            grid: Array(cellsCount).fill(false)
          },
          playersCount: 1,
          p1Active: true,
          p2Active: false,
          recentAction: 'init'
        };

        const docRef = doc(db, 'rooms', roomId);
        try {
          await setDoc(docRef, initialRoom);
          // Dynamic query pushstate to make sure the URL in the address bar is copyable
          const newUrl = `${window.location.protocol}//${window.location.host}${window.location.pathname}?room=${roomId}`;
          window.history.pushState({ path: newUrl }, '', newUrl);

          onStart({
            player1Name: nextP1Name,
            player2Name: 'Waiting...',
            mode: 'ONLINE',
            botDifficulty: 'MEDIUM',
            targetRule,
            gridSize,
            shuffleEveryRound,
            onlineRoomId: roomId,
            onlinePlayerRole: 'P1'
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}`);
        }
      }
    } else {
      // Vs Bot
      onStart({
        player1Name: player1Name.trim() || 'Player 1',
        player2Name: `Bot (${botDifficulty === 'EASY' ? 'Easy' : botDifficulty === 'MEDIUM' ? 'Medium' : 'Expert'})`,
        mode: 'VS_BOT',
        botDifficulty,
        targetRule,
        gridSize,
        shuffleEveryRound
      });
    }
  };

  if (loadingRoom) {
    return (
      <div className="w-full max-w-md mx-auto p-12 border-4 border-indigo-900 bg-indigo-950/80 rounded-3xl text-white text-center space-y-5 shadow-xl relative overflow-hidden" id="loading_screen">
        <Sparkles className="mx-auto text-yellow-305 animate-spin" size={36} />
        <h3 className="font-display text-2xl text-yellow-300 animate-pulse">Connecting to Lobby...</h3>
        <p className="text-xs text-indigo-200 font-extrabold tracking-wider uppercase">Preparing your real-time duel arena.</p>
      </div>
    );
  }

  if (roomError) {
    return (
      <div className="w-full max-w-md mx-auto p-10 border-4 border-rose-900 bg-stone-900 rounded-3xl text-white text-center space-y-5 shadow-xl" id="error_screen">
        <span className="text-5xl animate-bounce block">⚠️</span>
        <h3 className="font-display text-2xl text-rose-300">Room Not Found</h3>
        <p className="text-xs text-stone-300 font-bold">{roomError}</p>
        <button
          onClick={() => {
            window.history.pushState({}, '', window.location.pathname);
            window.location.reload();
          }}
          className="btn-pop w-full bg-indigo-600 hover:bg-indigo-500 py-3 rounded-2xl font-sans font-black text-white text-xs border-b-4 border-indigo-800"
        >
          Back to Main Menu
        </button>
      </div>
    );
  }

  if (onlineRoomData) {
    return (
      <div className="w-full max-w-md mx-auto p-6 border-4 border-emerald-900 bg-indigo-950/90 rounded-3xl text-white shadow-2xl relative overflow-hidden" id="join_room_container">
        {/* Notebook Red Margin Line */}
        <div className="absolute left-6 top-0 bottom-0 w-[2.5px] bg-red-400 pointer-events-none" />
        <div className="pl-6 space-y-5 text-left">
          <div>
            <span className="text-[10px] uppercase font-black tracking-widest text-emerald-400">ONLINE DUEL INVITATION</span>
            <h2 className="font-display text-2xl text-yellow-300 mt-1">JOIN THE DUEL!</h2>
          </div>
          
          <div className="bg-indigo-900/50 p-4 rounded-2xl border-2 border-indigo-800 space-y-2 font-bold text-xs text-indigo-100">
            <p className="flex justify-between">
              <span>Challenger:</span>
              <span className="text-white">{onlineRoomData.p1State?.name || 'Player 1'}</span>
            </p>
            <p className="flex justify-between">
              <span>Grid Size:</span>
              <span className="text-white">{onlineRoomData.gridSize} × {onlineRoomData.gridSize} ({onlineRoomData.gridSize * onlineRoomData.gridSize} Cells)</span>
            </p>
            <p className="flex justify-between">
              <span>Target Selection:</span>
              <span className="text-white">{onlineRoomData.targetRule === 'AUTO' ? 'Automatic' : 'Manual'}</span>
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-indigo-200 mb-1.5">Your Name (Player 2)</label>
              <input
                type="text"
                maxLength={15}
                value={player2Name}
                onChange={(e) => setPlayer2Name(e.target.value)}
                className="w-full px-4 py-3 border-4 border-emerald-800/40 focus:border-emerald-500 rounded-2xl bg-indigo-900/60 font-sans font-bold focus:outline-none text-white text-sm"
                placeholder="Enter your name"
                required
              />
            </div>

            <button
              type="submit"
              className="btn-pop w-full bg-emerald-550 hover:bg-emerald-400 text-white font-display text-lg py-3.5 px-6 rounded-2xl shadow-[0_5px_0_#064e3b] border-2 border-emerald-600 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              ENTER THE DUEL ARENA
              <ArrowRight size={20} className="stroke-[3]" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl mx-auto p-4 md:p-6" id="main_menu_container">
      {/* Decorative Top header or toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-center mb-8 gap-4 border-b border-white/20 pb-4">
        <div className="flex flex-col items-center sm:items-start text-center sm:text-left">
          <h1 className="font-display tracking-wider text-5xl text-yellow-300 drop-shadow-[0_4px_0_rgba(0,0,0,0.3)] animate-wiggle">
            CROSS NUMBERS!
          </h1>
          <p className="text-indigo-150 font-sans font-extrabold uppercase tracking-widest text-xs mt-1 bg-indigo-900/40 px-3.5 py-1 rounded-full border border-white/10 inline-flex items-center gap-1">
            <Sparkles size={12} className="text-yellow-300 animate-spin" />
            The Ultimate Paper & Pen Speed Duel
          </p>
        </div>
        
        <div className="flex gap-2">
          <button
            onClick={() => { setShowHelp(!showHelp); gameAudio.playMark(); }}
            className="btn-pop flex items-center gap-1.5 px-4 py-2 rounded-2xl border-b-4 border-sky-600 bg-sky-400 font-sans font-bold text-white hover:bg-sky-300 transition-colors text-sm shadow-md"
            title="How to Play"
            type="button"
            id="help_btn"
          >
            <HelpCircle size={16} />
            <span>How to Play</span>
          </button>
          
          <button
            onClick={handleToggleMute}
            className="btn-pop p-2.5 rounded-2xl border-b-4 border-indigo-700 bg-indigo-500 hover:bg-indigo-400 text-white transition-colors shadow-md"
            title={muted ? "Unmute" : "Muted"}
            type="button"
            id="mute_btn"
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        
        {/* Help Screen Box Overlay / Inline Drawer */}
        {showHelp && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }} 
            animate={{ opacity: 1, y: 0 }}
            className="col-span-full border-4 border-yellow-300 bg-indigo-950/70 backdrop-blur-md p-6 rounded-3xl text-white shadow-xl"
            id="rules_helper"
          >
            <h3 className="font-display text-2xl text-yellow-300 mb-3 flex items-center gap-2">
              <Sparkles size={22} className="text-yellow-400 animate-pulse" />
              Rules & How to Play Cross Numbers
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm leading-relaxed">
              <div className="space-y-3">
                <p>
                  <strong>1. Two Sheets of Paper:</strong> Each player has a sheet of empty grid cells (e.g., 5x5). In the center of the table lies a large board filled with random numbers from <strong>1 to 100</strong>.
                </p>
                <p>
                  <strong>2. Search vs. Cross Out:</strong> Players rotate roles. When you are the <strong>Finder</strong>:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-xs text-indigo-200">
                  <li>The game displays a target number at the top center.</li>
                  <li>You must quickly scan the center board and tap that target number as fast as possible!</li>
                </ul>
              </div>
              <div className="space-y-3">
                <p>
                  <strong>3. Cross Out Opponent&apos;s Grid:</strong> While you are busy searching for the number, <strong>your opponent taps their grid layout as fast as they can to draw &apos;X&apos; marks</strong>.
                </p>
                <p>
                  <strong>4. Speed is Everything:</strong> The longer you take to find your target number, the more time your opponent gets to cover and mark &apos;X&apos; on their grids.
                </p>
                <p className="font-black text-yellow-300 border-t border-white/20 pt-3 mt-3 text-base flex items-center gap-2">
                  <span>🏆</span> The first player to fully cover their paper grid with &apos;X&apos; marks wins!
                </p>
              </div>
            </div>
          </motion.div>
        )}
            {/* Main Settings Card: Skeuomorphic notebook paper theme */}
        <form 
          onSubmit={handleSubmit} 
          className="lg:col-span-3 paper-sheet border-4 border-indigo-900 rounded-3xl p-6 md:p-8 relative overflow-hidden"
          id="config_form"
        >
          {/* Notebook Red Margin Line */}
          <div className="absolute left-5 top-0 bottom-0 w-[3px] bg-red-400 pointer-events-none" />
          
          <div className="pl-6 md:pl-8 text-stone-800">
            <h2 className="font-display text-2xl text-indigo-950 mb-6 flex items-center gap-2.5">
              <span>🎮</span> Your Rule Setup
            </h2>

            {/* Mode selection */}
            <div className="mb-6">
              <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-2.5">Game Mode</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => { setMode('VS_BOT'); gameAudio.playMark(); }}
                  className={`btn-pop flex flex-col items-center justify-center gap-1.5 py-4 px-2 rounded-2xl border-4 text-center transition-all ${
                    mode === 'VS_BOT'
                      ? 'border-indigo-650 bg-indigo-600 text-white font-black shadow-[0_5px_0_#312e81]'
                      : 'border-stone-200 bg-stone-50 text-stone-600 font-bold shadow-[0_4px_0_#d6d3d1] hover:bg-stone-100'
                  }`}
                  id="mode_bot"
                >
                  <Cpu size={18} />
                  <span className="text-xs">Vs Computer</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('ONLINE'); gameAudio.playMark(); }}
                  className={`btn-pop flex flex-col items-center justify-center gap-1.5 py-4 px-2 rounded-2xl border-4 text-center transition-all ${
                    mode === 'ONLINE'
                      ? 'border-emerald-650 bg-emerald-605 text-white font-black shadow-[0_5px_0_#064e3b]'
                      : 'border-stone-200 bg-stone-50 text-stone-600 font-bold shadow-[0_4px_0_#d6d3d1] hover:bg-stone-100'
                  }`}
                  id="mode_online"
                >
                  <Globe size={18} />
                  <span className="text-xs">2 Players (Online)</span>
                </button>
              </div>
            </div>

            {/* Bot Difficulty (Conditional) */}
            {mode === 'VS_BOT' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mb-6 bg-yellow-105 border-4 border-yellow-450 p-4 rounded-2xl"
              >
                <label className="block text-xs font-black uppercase tracking-wider text-yellow-900 mb-2">
                  Bot Difficulty
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['EASY', 'MEDIUM', 'HARD'] as BotDifficulty[]).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => { setBotDifficulty(diff); gameAudio.playMark(); }}
                      className={`btn-pop py-2.5 text-xs rounded-xl border-2 font-black transition-all ${
                        botDifficulty === diff
                          ? 'bg-amber-400 border-amber-605 text-amber-950 shadow-[0_3px_0_#78350f]'
                          : 'bg-white border-yellow-250 text-yellow-905 shadow-[0_2px_0_#fef08a] hover:bg-yellow-50'
                      }`}
                    >
                      {diff === 'EASY' ? 'Easy' : diff === 'MEDIUM' ? 'Medium' : 'Expert!'}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-yellow-905 font-medium mt-3 font-bold">
                  {botDifficulty === 'EASY' && '💡 Relaxed Bot! Takes longer to find target numbers and crosses out cells slowly.'}
                  {botDifficulty === 'MEDIUM' && '💡 Normal balanced Bot. Operates at average human speeds.'}
                  {botDifficulty === 'HARD' && '⚡ SUPER FAST BOT! Light speed reflexes, the bot crosses out cells at a very aggressive pace!'}
                </p>
              </motion.div>
            )}

            {/* Grid size selection */}
            <div className="mb-6">
              <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-2.5 flex items-center gap-1.5">
                <Table size={16} />
                <span>X Grid Sheet Size</span>
              </label>
              <div className="grid grid-cols-4 gap-3">
                {[4, 5, 6, 8].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => { setGridSize(size); gameAudio.playMark(); }}
                    className={`btn-pop py-3 rounded-2xl border-4 transition-all text-center flex flex-col items-center justify-center ${
                      gridSize === size
                        ? 'border-emerald-650 bg-emerald-550 text-white font-black shadow-[0_4px_0_#064e3b]'
                        : 'border-stone-200 bg-stone-50 text-stone-700 shadow-[0_3px_0_#d6d3d1] hover:bg-stone-100'
                    }`}
                  >
                    <span className="text-sm font-black">{size} × {size}</span>
                    <span className="text-[10px] opacity-90 font-medium">{size * size} Cells</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Name inputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-1.5">Player 1 Name</label>
                <input
                  type="text"
                  maxLength={15}
                  value={player1Name}
                  onChange={(e) => setPlayer1Name(e.target.value)}
                  className="w-full px-4 py-3 border-4 border-indigo-900/20 focus:border-indigo-900 rounded-2xl bg-stone-50 font-sans font-bold focus:outline-none text-stone-800"
                  placeholder="Player 1"
                  required
                />
              </div>

              {mode === 'ONLINE' ? (
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-1.5">Player 2 (Remote)</label>
                  <div className="w-full px-4 py-3.5 border-4 border-dashed border-emerald-300 rounded-2xl bg-emerald-50 text-emerald-700 font-extrabold select-none text-xs">
                    🔗 Invited via Live Link
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-1.5">Computer Player</label>
                  <div className="w-full px-4 py-3.5 border-4 border-dashed border-stone-200 rounded-2xl bg-stone-100 text-stone-500 font-extrabold select-none">
                    🤖 Computer (AI)
                  </div>
                </div>
              )}
            </div>

            {/* Target Number Selection Method */}
            <div className="mb-6">
              <label className="block text-xs font-black uppercase tracking-wider text-indigo-900/60 mb-2.5">Target Number Selection</label>
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => { setTargetRule('AUTO'); gameAudio.playMark(); }}
                  className={`btn-pop flex flex-col p-4 rounded-2xl border-4 transition-all leading-tight text-left ${
                    targetRule === 'AUTO'
                      ? 'border-indigo-650 bg-indigo-600 text-white font-black shadow-[0_4px_0_#312e81]'
                      : 'border-stone-200 bg-stone-50 text-stone-700 shadow-[0_3px_0_#d6d3d1] hover:bg-stone-100'
                  }`}
                >
                  <span className="text-sm font-black">Auto Random (Fast)</span>
                  <span className="text-[10px] font-bold opacity-80 mt-1">System instantly picks a random target number</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setTargetRule('MANUAL'); gameAudio.playMark(); }}
                  className={`btn-pop flex flex-col p-4 rounded-2xl border-4 transition-all leading-tight text-left ${
                    targetRule === 'MANUAL'
                      ? 'border-indigo-650 bg-indigo-600 text-white font-black shadow-[0_4px_0_#312e81]'
                      : 'border-stone-200 bg-stone-50 text-stone-700 shadow-[0_3px_0_#d6d3d1] hover:bg-stone-100'
                  }`}
                  disabled={mode === 'VS_BOT'}
                  title={mode === 'VS_BOT' ? 'This feature requires 2 Players mode' : undefined}
                  style={{ opacity: mode === 'VS_BOT' ? 0.4 : 1 }}
                >
                  <span className="text-sm font-black">Opponent Chooses Target</span>
                  <span className="text-[10px] font-bold opacity-80 mt-1">Player chooses a secret number before the duel starts</span>
                </button>
              </div>
            </div>

            {/* Additional game modifiers (Shuffle board every round) */}
            <div className="mb-8 flex items-start gap-2.5 self-start select-none">
              <input
                type="checkbox"
                id="shuffle_checkbox"
                checked={shuffleEveryRound}
                onChange={(e) => { setShuffleEveryRound(e.target.checked); gameAudio.playMark(); }}
                className="w-5 h-5 text-indigo-605 border-stone-300 rounded focus:ring-indigo-505 mt-0.5 cursor-pointer"
              />
              <label htmlFor="shuffle_checkbox" className="text-xs text-stone-605 cursor-pointer font-bold leading-tight">
                🔄 Reshuffle the 1-100 central board after each role swap to increase excitement!
              </label>
            </div>

            {/* PLAY BUTTON */}
            <button
              type="submit"
              className="btn-pop w-full bg-yellow-400 text-indigo-950 font-display text-xl py-4 px-6 rounded-2xl shadow-[0_6px_0_#b45309] border-2 border-yellow-500 hover:bg-yellow-300 transition-all flex items-center justify-center gap-2 cursor-pointer"
              id="start_match_btn"
            >
              PLAY DUEL NOW
              <ArrowRight size={22} className="stroke-[3]" />
            </button>
          </div>
        </form>

        {/* Side Panel: Quick visual layout summary with colorful components */}
        <div className="lg:col-span-2 space-y-6">
          <Leaderboard />

          <div className="border-4 border-indigo-900 bg-white/10 backdrop-blur-md rounded-3xl p-6 shadow-lg text-white">
            <h4 className="font-display text-xl text-yellow-300 mb-4 flex items-center gap-1.5">
              <span>📋</span> The Three-Sheets Duel
            </h4>
            <div className="text-xs space-y-4">
              <div className="flex gap-3 items-start">
                <span className="flex items-center justify-center w-7 h-7 rounded-full bg-yellow-450 border-2 border-white text-indigo-950 text-xs font-black shrink-0 shadow-sm leading-none">1</span>
                <div>
                  <p className="font-black text-sm text-yellow-305">Target Decided</p>
                  <p className="text-indigo-100 mt-0.5 font-bold">The Finder spots the target number on the central board.</p>
                </div>
              </div>
              <div className="flex gap-3 items-start">
                <span className="flex items-center justify-center w-7 h-7 rounded-full bg-rose-450 border-2 border-white text-white text-xs font-black shrink-0 shadow-sm leading-none">2</span>
                <div>
                  <p className="font-black text-sm text-rose-305">Speed War</p>
                  <p className="text-indigo-100 mt-0.5 font-bold">While the Finder searches the 100 numbers in the center, the opponent cross-circles X marks on their own sheets!</p>
                </div>
              </div>
              <div className="flex gap-3 items-start">
                <span className="flex items-center justify-center w-7 h-7 rounded-full bg-emerald-450 border-2 border-white text-white text-xs font-black shrink-0 shadow-sm leading-none">3</span>
                <div>
                  <p className="font-black text-sm text-emerald-305">Successful Seek</p>
                  <p className="text-indigo-100 mt-0.5 font-bold">The moment the Finder hits the target, the board locks and the round ends.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-yellow-400 text-indigo-950 border-4 border-indigo-900 rounded-3xl p-6 shadow-lg space-y-3">
            <h5 className="font-display text-lg flex items-center gap-2">
              ⚡ Lightning Fingers Tip:
            </h5>
            <p className="text-xs font-bold leading-relaxed">
              Play this battle on a laptop or tablet placed between the two of you. Use eagle eyes to scan the target number and force your opponent to panic-cross!
            </p>
          </div>

          {/* New tactile link sharing card */}
          <div className="border-4 border-emerald-900 bg-indigo-900/40 rounded-3xl p-6 shadow-lg text-white space-y-4" id="share_friend_card">
            <h4 className="font-display text-xl text-yellow-300 flex items-center gap-2">
              <Share2 size={20} className="text-yellow-405 animate-pulse" />
              <span>Challenge a Friend!</span>
            </h4>
            <p className="text-xs text-indigo-150 font-bold leading-relaxed">
              Play this battle with a friend or challenge an opponent on the spot. Copy the direct game link below:
            </p>
            
            <div className="flex gap-2 bg-indigo-950 border-2 border-indigo-800 rounded-2xl p-1.5 items-center relative overflow-hidden">
              <input 
                type="text" 
                readOnly 
                value={(() => {
                  let url = typeof window !== 'undefined' ? window.location.href : '';
                  if (url.includes('ais-dev-')) {
                    url = url.replace('ais-dev-', 'ais-pre-');
                  }
                  return url;
                })()}
                className="bg-transparent text-indigo-200 text-xs font-mono px-3 py-1.5 focus:outline-none flex-grow overflow-hidden select-all"
                title="Game Link"
              />
              <button
                onClick={handleCopyLink}
                className={`btn-pop shrink-0 font-sans font-black text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-md transition-colors ${
                  copied 
                    ? 'bg-emerald-500 border-b-4 border-emerald-700 text-white' 
                    : 'bg-yellow-400 border-b-4 border-yellow-600 text-indigo-950 hover:bg-yellow-300'
                }`}
                type="button"
                id="copy_share_link_btn"
              >
                {copied ? <Check size={14} className="stroke-[3]" /> : <Copy size={14} className="stroke-[3]" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
