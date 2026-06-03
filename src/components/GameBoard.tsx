import React, { useState, useEffect, useRef } from 'react';
import { GameConfig, PlayerState, GameState } from '../types';
import { gameAudio } from '../utils/audio';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Play, RotateCcw, Clock, Trophy, RefreshCw, X, Circle, 
  ArrowRight, ShieldAlert, Sparkles, Zap, Minimize, Volume2, VolumeX, Eye, Copy, Check
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../utils/firebase';
import { doc, onSnapshot, updateDoc, getDoc, setDoc } from 'firebase/firestore';
import Leaderboard from './Leaderboard';

interface GameBoardProps {
  config: GameConfig;
  onExit: () => void;
}

interface Particle {
  id: number;
  x: number;
  y: number;
  color: string;
}

export default function GameBoard({ config, onExit }: GameBoardProps) {
  // Board configuration
  const cellsCount = config.gridSize * config.gridSize;

  // Game board alphanumeric generator (exactly 70 elements: 7 columns x 10 rows, using shuffled A-Z and 1-50)
  const generateShuffledNumbers = (): (string | number)[] => {
    const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
    const nums = Array.from({ length: 50 }, (_, i) => i + 1);
    const combined: (string | number)[] = [...letters, ...nums];
    for (let i = combined.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [combined[i], combined[j]] = [combined[j], combined[i]];
    }
    // Take exactly 70 elements to perfectly fit the 7x10 grid layout
    return combined.slice(0, 70);
  };

  // State Declarations
  const [boardNumbers, setBoardNumbers] = useState<(string | number)[]>(() => generateShuffledNumbers());
  const [usedNumbers, setUsedNumbers] = useState<(string | number)[]>([]);
  const [targetNumber, setTargetNumber] = useState<string | number | null>(null);
  const [targetSelectionActive, setTargetSelectionActive] = useState<boolean>(false);
  const [isHandoverPhase, setIsHandoverPhase] = useState<boolean>(false);

  // Score & Round Tracking
  const [roundNumber, setRoundNumber] = useState<number>(1);
  const [activeHunter, setActiveHunter] = useState<'P1' | 'P2'>('P1'); // Hunter is looking, other player is marking X
  const [internalState, setInternalState] = useState<GameState>('READY_TO_START'); // READY_TO_START | PLAYING | ROUND_END | GAME_OVER
  
  // Players state
  const [p1State, setP1State] = useState<PlayerState>({
    name: config.player1Name,
    grid: Array(cellsCount).fill(false)
  });
  const [p2State, setP2State] = useState<PlayerState>({
    name: config.player2Name,
    grid: Array(cellsCount).fill(false)
  });

  // Track player grids with stable refs to bypass effect restarts
  const p1GridRef = useRef(p1State.grid);
  const p2GridRef = useRef(p2State.grid);

  useEffect(() => {
    p1GridRef.current = p1State.grid;
  }, [p1State.grid]);

  useEffect(() => {
    p2GridRef.current = p2State.grid;
  }, [p2State.grid]);

  // Timers and stats
  const [secondsElapsed, setSecondsElapsed] = useState<number>(0);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const [p1MarkedThisRound, setP1MarkedThisRound] = useState<number>(0);
  const [p2MarkedThisRound, setP2MarkedThisRound] = useState<number>(0);
  const [wrongClicksCount, setWrongClicksCount] = useState<number>(0);
  const [winnerName, setWinnerName] = useState<string>('');
  
  // Player specific fastest round (search target) time trackers
  const [p1BestFindTime, setP1BestFindTime] = useState<number | null>(null);
  const [p2BestFindTime, setP2BestFindTime] = useState<number | null>(null);
  const leaderboardSavedRef = useRef<boolean>(false);

  // Trigger recording user stats to leaderboard when a match reaches GAME_OVER
  useEffect(() => {
    if (internalState !== 'GAME_OVER') {
      leaderboardSavedRef.current = false;
      return;
    }

    const saveToLeaderboard = async () => {
      if (!winnerName || leaderboardSavedRef.current) return;
      
      let myName = '';
      let isWinner = false;
      let myBestTime: number | null = null;

      if (config.mode === 'ONLINE') {
        if (config.onlinePlayerRole === 'P1') {
          myName = p1State.name;
          isWinner = p1State.name === winnerName;
          myBestTime = p1BestFindTime;
        } else {
          myName = p2State.name;
          isWinner = p2State.name === winnerName;
          myBestTime = p2BestFindTime;
        }
      } else {
        // VS_BOT: Save Player 1 (user) stats only
        myName = p1State.name;
        isWinner = p1State.name === winnerName;
        myBestTime = p1BestFindTime;
      }

      const cleanName = myName.trim();
      // Guard against placeholder / system names
      if (!cleanName || cleanName.toLowerCase().includes('bot') || cleanName.toLowerCase().includes('waiting')) {
        return;
      }

      leaderboardSavedRef.current = true;
      const leaderDocRef = doc(db, 'leaderboard', cleanName);

      try {
        const snap = await getDoc(leaderDocRef);
        if (snap.exists()) {
          const data = snap.data();
          const currentWins = data.winsCount || 0;
          const currentGames = data.gamesPlayed || 0;
          const previousFastest = data.fastestTime;

          let newFastest = previousFastest;
          if (isWinner && myBestTime !== null) {
            if (previousFastest === undefined || previousFastest === null || myBestTime < previousFastest) {
              newFastest = myBestTime;
            }
          }

          await setDoc(leaderDocRef, {
            playerName: cleanName,
            winsCount: currentWins + (isWinner ? 1 : 0),
            gamesPlayed: currentGames + 1,
            fastestTime: newFastest ? parseFloat(newFastest.toFixed(2)) : null,
            updatedAt: new Date().toISOString()
          }, { merge: true });
        } else {
          await setDoc(leaderDocRef, {
            playerName: cleanName,
            winsCount: isWinner ? 1 : 0,
            gamesPlayed: 1,
            fastestTime: isWinner && myBestTime !== null ? parseFloat(myBestTime.toFixed(2)) : null,
            updatedAt: new Date().toISOString()
          });
        }
      } catch (err) {
        console.warn("Could not save leaderboard session stats:", err);
      }
    };

    saveToLeaderboard();
  }, [internalState, winnerName, p1State.name, p2State.name, p1BestFindTime, p2BestFindTime, config.mode, config.onlinePlayerRole]);
  
  // Bot variables
  const [botScanningIndex, setBotScanningIndex] = useState<number | null>(null);
  const [botTimeLimit, setBotTimeLimit] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(gameAudio.getMuteState());

  // Click Particles
  const [particles, setParticles] = useState<Particle[]>([]);
  const particleIdCounter = useRef(0);

  // Refs for tracking responsive canvas elements
  const centerBoardRef = useRef<HTMLDivElement>(null);

  // Real-time synchronization elements
  const [onlinePlayersCount, setOnlinePlayersCount] = useState<number>(1);
  const [lobbyCopied, setLobbyCopied] = useState<boolean>(false);
  const lastActionRef = useRef<string>('');

  const updateRoomDoc = async (fields: Partial<any>) => {
    if (config.mode !== 'ONLINE' || !config.onlineRoomId) return;
    const docRef = doc(db, 'rooms', config.onlineRoomId);
    try {
      await updateDoc(docRef, {
        ...fields,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${config.onlineRoomId}`);
    }
  };

  // Realtime subscription hook
  useEffect(() => {
    if (config.mode !== 'ONLINE' || !config.onlineRoomId) return;

    const docRef = doc(db, 'rooms', config.onlineRoomId);
    const unsubscribe = onSnapshot(docRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.boardNumbers) setBoardNumbers(data.boardNumbers);
        if (data.usedNumbers) setUsedNumbers(data.usedNumbers);
        if (data.targetNumber !== undefined) setTargetNumber(data.targetNumber);
        if (data.roundNumber !== undefined) setRoundNumber(data.roundNumber);
        if (data.activeHunter) setActiveHunter(data.activeHunter);
        if (data.internalState) {
          setInternalState(data.internalState);
          // Set handover phase locally if state matches ready
          if (data.internalState === 'READY_TO_START' && data.targetNumber !== null) {
            setIsHandoverPhase(true);
            setTargetSelectionActive(false);
          } else if (data.internalState === 'READY_TO_START' && data.targetNumber === null) {
            setIsHandoverPhase(false);
            setTargetSelectionActive(true);
          } else {
            setIsHandoverPhase(false);
            setTargetSelectionActive(false);
          }
        }
        if (data.p1State) setP1State(data.p1State);
        if (data.p2State) setP2State(data.p2State);
        if (data.playersCount) setOnlinePlayersCount(data.playersCount);
        if (data.winnerName !== undefined) setWinnerName(data.winnerName);
        if (data.wrongClicksCount !== undefined) setWrongClicksCount(data.wrongClicksCount);
        if (data.p1MarkedThisRound !== undefined) setP1MarkedThisRound(data.p1MarkedThisRound);
        if (data.p2MarkedThisRound !== undefined) setP2MarkedThisRound(data.p2MarkedThisRound);

        // Sound triggers on action updates
        if (data.recentAction && data.recentAction !== lastActionRef.current) {
          if (data.recentAction.includes('mark')) {
            gameAudio.playMark();
          } else if (data.recentAction === 'finder-success') {
            gameAudio.playSuccess();
          } else if (data.recentAction === 'wrong-click') {
            gameAudio.playIncorrect();
          } else if (data.recentAction === 'start-playing') {
            gameAudio.playWhistle();
          } else if (data.recentAction === 'next-round') {
            gameAudio.playMark();
          } else if (data.recentAction === 'replay') {
            gameAudio.playWhistle();
          }
          lastActionRef.current = data.recentAction;
        }
      }
    }, (error) => {
      console.error("Firestore onSnapshot error:", error);
    });

    return () => unsubscribe();
  }, [config.mode, config.onlineRoomId]);

  // Synchronize timer states locally when playing
  useEffect(() => {
    if (internalState === 'PLAYING') {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setSecondsElapsed(prev => prev + 0.1);
      }, 100);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [internalState]);

  // Mute control helper
  const handleToggleMute = () => {
    const newVal = gameAudio.toggleMute();
    setIsMuted(newVal);
  };

  // Generate randomized target selection recommendation
  const pickRandomTarget = () => {
    const available = boardNumbers.filter(n => !usedNumbers.includes(n));
    if (available.length === 0) return boardNumbers[Math.floor(Math.random() * boardNumbers.length)];
    return available[Math.floor(Math.random() * available.length)];
  };

  // Helper to trigger particle explosion inside boxes
  const spawnParticles = (clientX: number, clientY: number, color: string = '#ec4899') => {
    const list: Particle[] = [];
    const count = 8;
    for (let i = 0; i < count; i++) {
      list.push({
        id: particleIdCounter.current++,
        x: clientX,
        y: clientY,
        color
      });
    }
    setParticles(prev => [...prev, ...list]);
    setTimeout(() => {
      setParticles(prev => prev.filter(p => !list.includes(p)));
    }, 800);
  };

  // Initialize a new round
  const startNewRoundSetup = async () => {
    const shuffledNumbers = generateShuffledNumbers();
    const isManual = config.targetRule === 'MANUAL';

    if (config.mode === 'ONLINE') {
      const nextBoardNumbers = config.shuffleEveryRound ? shuffledNumbers : boardNumbers;
      let nextTargetSelected: string | number | null = null;
      if (!isManual) {
        const available = nextBoardNumbers.filter(n => !usedNumbers.includes(n));
        nextTargetSelected = available.length > 0 
          ? available[Math.floor(Math.random() * available.length)] 
          : nextBoardNumbers[Math.floor(Math.random() * nextBoardNumbers.length)];
      }

      await updateRoomDoc({
        secondsElapsed: 0,
        wrongClicksCount: 0,
        p1MarkedThisRound: 0,
        p2MarkedThisRound: 0,
        boardNumbers: nextBoardNumbers,
        targetNumber: nextTargetSelected,
        internalState: 'READY_TO_START',
        recentAction: 'new-round-setup'
      });
    } else {
      if (config.shuffleEveryRound) {
        setBoardNumbers(shuffledNumbers);
      }

      setSecondsElapsed(0);
      setWrongClicksCount(0);
      setP1MarkedThisRound(0);
      setP2MarkedThisRound(0);

      const target = pickRandomTarget();
      setTargetNumber(target);
      setIsHandoverPhase(true);
      setInternalState('READY_TO_START');
      setTargetSelectionActive(false);
    }
  };

  // When opponent selected the target manually
  const handleManualTargetSelect = async (num: string | number) => {
    gameAudio.playSuccess();
    if (config.mode === 'ONLINE') {
      await updateRoomDoc({
        targetNumber: num,
        recentAction: 'manual-target-select'
      });
    } else {
      setTargetNumber(num);
      setTargetSelectionActive(false);
      setIsHandoverPhase(true);
    }
  };

  // Start the actual timer/gameplay
  const triggerRoundPlay = async () => {
    gameAudio.playWhistle();
    if (config.mode === 'ONLINE') {
      await updateRoomDoc({
        internalState: 'PLAYING',
        recentAction: 'start-playing'
      });
    } else {
      setIsHandoverPhase(false);
      setInternalState('PLAYING');

      // Setup Bot parameters if system is playing
      if (config.mode === 'VS_BOT' && activeHunter === 'P2') {
        let baseSec = 5;
        let variance = 6;
        if (config.botDifficulty === 'EASY') { baseSec = 6; variance = 8; }
        else if (config.botDifficulty === 'MEDIUM') { baseSec = 4; variance = 5; }
        else if (config.botDifficulty === 'HARD') { baseSec = 2.0; variance = 2.5; }
        
        const seekDuration = baseSec + Math.random() * variance;
        setBotTimeLimit(seekDuration);
      }
    }
  };

  // Monitor grid states to trigger Game over Realtime
  useEffect(() => {
    const p1Full = p1State.grid.every(v => v === true);
    const p2Full = p2State.grid.every(v => v === true);

    if (p1Full || p2Full) {
      const winName = p1Full && p2Full ? 'Seri! Keduanya Penuh Bersamaan!' : (p1Full ? p1State.name : p2State.name);
      if (config.mode === 'ONLINE') {
        if (internalState !== 'GAME_OVER') {
          updateRoomDoc({
            internalState: 'GAME_OVER',
            winnerName: winName,
            recentAction: 'game-over'
          });
          gameAudio.playFanfare();
        }
      } else {
        setInternalState('GAME_OVER');
        setWinnerName(winName);
        gameAudio.playFanfare();
      }
    }
  }, [p1State.grid, p2State.grid, config.mode, internalState]);

  // SCENARIO 1: Bot is MARKER (P1 is Hunter, Bot P2 is auto-crossing sheet)
  useEffect(() => {
    if (internalState !== 'PLAYING') return;
    if (config.mode !== 'VS_BOT') return;
    if (activeHunter !== 'P1') return;

    let markDelay = 1000;
    if (config.botDifficulty === 'EASY') markDelay = 1600;
    else if (config.botDifficulty === 'MEDIUM') markDelay = 1050;
    else if (config.botDifficulty === 'HARD') markDelay = 600;

    const botInterval = setInterval(() => {
      const emptyIndices: number[] = [];
      p2GridRef.current.forEach((marked, idx) => {
        if (!marked) emptyIndices.push(idx);
      });

      if (emptyIndices.length > 0) {
        const randomIndex = emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
        setP2State(prev => {
          const nextGrid = [...prev.grid];
          nextGrid[randomIndex] = true;
          return { ...prev, grid: nextGrid };
        });
        setP2MarkedThisRound(prev => prev + 1);
        gameAudio.playMark();

        // Spawn beautiful green/red ink particle explosion at the marked cell's DOM center
        setTimeout(() => {
          const element = document.getElementById(`p2-cell-${randomIndex}`);
          if (element) {
            const rect = element.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            spawnParticles(x, y, '#ef4444');
          }
        }, 50);
      }
    }, markDelay);

    return () => {
      clearInterval(botInterval);
    };
  }, [internalState, activeHunter, config.mode, config.botDifficulty]);

  // SCENARIO 2: Bot is HUNTER (P2 is Hunter, Bot is auto-finding center target)
  useEffect(() => {
    if (internalState !== 'PLAYING') return;
    if (config.mode !== 'VS_BOT') return;
    if (activeHunter !== 'P2') return;

    // Pulse visual scans
    const botScanInterval = setInterval(() => {
      const randIndex = Math.floor(Math.random() * boardNumbers.length);
      setBotScanningIndex(randIndex);
      setTimeout(() => setBotScanningIndex(null), 195);
    }, 450);

    // Solve after delay
    const timer = setTimeout(() => {
      if (targetNumber !== null) {
        handleFinderSuccess(targetNumber);
      }
    }, botTimeLimit * 1000);

    return () => {
      clearInterval(botScanInterval);
      clearTimeout(timer);
    };
  }, [internalState, activeHunter, config.mode, botTimeLimit, targetNumber, boardNumbers.length]);

  // When Finder successfully clicks the target number
  const handleFinderSuccess = async (num: string | number) => {
    if (internalState !== 'PLAYING') return;

    if (config.mode === 'ONLINE') {
      if (activeHunter !== config.onlinePlayerRole) return;

      if (num !== targetNumber) {
        gameAudio.playIncorrect();
        await updateRoomDoc({
          wrongClicksCount: wrongClicksCount + 1,
          recentAction: 'wrong-click'
        });
        return;
      }

      gameAudio.playSuccess();
      
      // Update local best scan record
      if (config.onlinePlayerRole === 'P1') {
        setP1BestFindTime(prev => (prev === null || secondsElapsed < prev) ? secondsElapsed : prev);
      } else {
        setP2BestFindTime(prev => (prev === null || secondsElapsed < prev) ? secondsElapsed : prev);
      }

      await updateRoomDoc({
        usedNumbers: [...usedNumbers, num],
        internalState: 'ROUND_END',
        recentAction: 'finder-success'
      });
    } else {
      if (num !== targetNumber) {
        setWrongClicksCount(prev => prev + 1);
        gameAudio.playIncorrect();
        return;
      }

      // Success!
      gameAudio.playSuccess();
      
      // Update local best scan record for VS_BOT
      if (activeHunter === 'P1') {
        setP1BestFindTime(prev => (prev === null || secondsElapsed < prev) ? secondsElapsed : prev);
      } else {
        setP2BestFindTime(prev => (prev === null || secondsElapsed < prev) ? secondsElapsed : prev);
      }

      setUsedNumbers(prev => [...prev, num]);
      setInternalState('ROUND_END');
    }
  };

  // Manual marking click by Marker
  const handleMarkCell = async (playerIndex: number, e: React.MouseEvent<HTMLButtonElement>) => {
    if (internalState !== 'PLAYING') return;

    // Get mouse coordinates for particle blast
    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const cellIdx = parseInt(e.currentTarget.dataset.index || '0');

    if (config.mode === 'ONLINE') {
      if (config.onlinePlayerRole === 'P1' && activeHunter === 'P2' && playerIndex === 1) {
        if (p1State.grid[cellIdx]) return;
        const nextGrid = [...p1State.grid];
        nextGrid[cellIdx] = true;
        spawnParticles(x, y, '#3b82f6');
        gameAudio.playMark();
        await updateRoomDoc({
          'p1State.grid': nextGrid,
          p1MarkedThisRound: p1MarkedThisRound + 1,
          recentAction: `p1-mark-${cellIdx}`
        });
      } else if (config.onlinePlayerRole === 'P2' && activeHunter === 'P1' && playerIndex === 2) {
        if (p2State.grid[cellIdx]) return;
        const nextGrid = [...p2State.grid];
        nextGrid[cellIdx] = true;
        spawnParticles(x, y, '#ef4444');
        gameAudio.playMark();
        await updateRoomDoc({
          'p2State.grid': nextGrid,
          p2MarkedThisRound: p2MarkedThisRound + 1,
          recentAction: `p2-mark-${cellIdx}`
        });
      }
    } else {
      if (activeHunter === 'P1') {
        if (playerIndex === 2) {
          if (config.mode === 'VS_BOT') return;
          if (p2State.grid[cellIdx]) return;

          setP2State(prev => {
            const nextGrid = [...prev.grid];
            nextGrid[cellIdx] = true;
            return { ...prev, grid: nextGrid };
          });
          setP2MarkedThisRound(prev => prev + 1);
          spawnParticles(x, y, '#ef4444');
          gameAudio.playMark();
        }
      } else {
        if (playerIndex === 1) {
          if (p1State.grid[cellIdx]) return;

          setP1State(prev => {
            const nextGrid = [...prev.grid];
            nextGrid[cellIdx] = true;
            return { ...prev, grid: nextGrid };
          });
          setP1MarkedThisRound(prev => prev + 1);
          spawnParticles(x, y, '#3b82f6');
          gameAudio.playMark();
        }
      }
    }
  };

  // Go to next round (swap roles)
  const proceedToNextRound = async () => {
    const nextHunter = activeHunter === 'P1' ? 'P2' : 'P1';
    const nextRound = roundNumber + 1;

    if (config.mode === 'ONLINE') {
      const nextBoardNumbers = config.shuffleEveryRound ? generateShuffledNumbers() : boardNumbers;
      let nextTargetSelected: string | number | null = null;
      if (config.targetRule === 'AUTO') {
        const available = nextBoardNumbers.filter(n => !usedNumbers.includes(n));
        nextTargetSelected = available.length > 0 
          ? available[Math.floor(Math.random() * available.length)] 
          : nextBoardNumbers[Math.floor(Math.random() * nextBoardNumbers.length)];
      }

      await updateRoomDoc({
        activeHunter: nextHunter,
        roundNumber: nextRound,
        boardNumbers: nextBoardNumbers,
        targetNumber: nextTargetSelected,
        internalState: 'READY_TO_START',
        recentAction: 'next-round',
        p1MarkedThisRound: 0,
        p2MarkedThisRound: 0,
        wrongClicksCount: 0,
        secondsElapsed: 0
      });
    } else {
      setActiveHunter(nextHunter);
      setRoundNumber(nextRound);
      startNewRoundSetup();
    }
  };

  // Completely reset match
  const handleResetMatch = async () => {
    setP1BestFindTime(null);
    setP2BestFindTime(null);
    if (config.mode === 'ONLINE') {
      const cleanGrid = Array(cellsCount).fill(false);
      const nextBoardNumbers = generateShuffledNumbers();

      await updateRoomDoc({
        usedNumbers: [],
        roundNumber: 1,
        activeHunter: 'P1',
        'p1State.grid': cleanGrid,
        'p2State.grid': cleanGrid,
        secondsElapsed: 0,
        wrongClicksCount: 0,
        p1MarkedThisRound: 0,
        p2MarkedThisRound: 0,
        boardNumbers: nextBoardNumbers,
        targetNumber: config.targetRule === 'MANUAL' ? null : nextBoardNumbers[Math.floor(Math.random() * nextBoardNumbers.length)],
        internalState: 'READY_TO_START',
        winnerName: '',
        recentAction: 'replay'
      });
    } else {
      setUsedNumbers([]);
      setRoundNumber(1);
      setActiveHunter('P1');
      setP1State({
        name: config.player1Name,
        grid: Array(cellsCount).fill(false)
      });
      setP2State({
        name: config.player2Name,
        grid: Array(cellsCount).fill(false)
      });
      setSecondsElapsed(0);
      setWrongClicksCount(0);
      setP1MarkedThisRound(0);
      setP2MarkedThisRound(0);
      setInternalState('READY_TO_START');
      
      const target = boardNumbers[Math.floor(Math.random() * boardNumbers.length)];
      setTargetNumber(target);
      setTargetSelectionActive(false);
      setIsHandoverPhase(true);
    }
  };

  // Seed on startup (disabled for online since Firestore manages it)
  useEffect(() => {
    if (config.mode !== 'ONLINE') {
      startNewRoundSetup();
    }
  }, []);

  // Auto-play trigger for Bot Hunter
  useEffect(() => {
    if (
      internalState === 'READY_TO_START' &&
      isHandoverPhase &&
      config.mode === 'VS_BOT' &&
      activeHunter === 'P2'
    ) {
      const timer = setTimeout(() => {
        triggerRoundPlay();
      }, 1600);
      return () => clearTimeout(timer);
    }
  }, [internalState, isHandoverPhase, config.mode, activeHunter]);

  // Determine active states for UI highlighters
  const p1IsHunter = activeHunter === 'P1';
  const p2IsHunter = activeHunter === 'P2';
  const markerName = p1IsHunter ? p2State.name : p1State.name;
  const hunterName = p1IsHunter ? p1State.name : p2State.name;

  const handleCopyLobbyUrl = () => {
    let host = window.location.host;
    if (host.includes('ais-dev-')) {
      host = host.replace('ais-dev-', 'ais-pre-');
    }
    const url = `${window.location.protocol}//${host}${window.location.pathname}?room=${config.onlineRoomId}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        setLobbyCopied(true);
        gameAudio.playSuccess();
        setTimeout(() => setLobbyCopied(false), 2200);
      });
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = url;
      textArea.style.position = "fixed";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setLobbyCopied(true);
      gameAudio.playSuccess();
      setTimeout(() => setLobbyCopied(false), 2200);
    }
  };

  if (config.mode === 'ONLINE' && onlinePlayersCount < 2) {
    return (
      <div className="w-full max-w-lg mx-auto my-12 p-8 border-4 border-indigo-900 bg-indigo-950/95 rounded-3xl text-white shadow-2xl relative overflow-hidden text-center space-y-6" id="online_waiting_lobby">
        <div className="absolute left-6 top-0 bottom-0 w-[2.5px] bg-red-400 pointer-events-none" />
        <div className="pl-6 space-y-5">
          <div className="animate-bounce inline-block text-5xl">⚡</div>
          <h2 className="font-display text-3xl text-yellow-300 font-black">Waiting for Opponent...</h2>
          <p className="text-xs text-indigo-150 font-bold leading-relaxed max-w-sm mx-auto">
            Your Room <span className="text-yellow-305 font-black px-2 py-0.5 bg-indigo-900 rounded-lg">{config.onlineRoomId}</span> is ready! Send the live link below to your friend on any device.
          </p>

          <div className="flex gap-2 bg-indigo-950 border-2 border-indigo-800 rounded-2xl p-1.5 items-center max-w-md mx-auto">
            <input 
              type="text" 
              readOnly 
              value={(() => {
                let host = window.location.host;
                if (host.includes('ais-dev-')) {
                  host = host.replace('ais-dev-', 'ais-pre-');
                }
                return `${window.location.protocol}//${host}${window.location.pathname}?room=${config.onlineRoomId}`;
              })()}
              className="bg-transparent text-indigo-300 text-xs px-2 py-1 focus:outline-none flex-grow overflow-hidden select-all font-bold"
            />
            <button
              onClick={handleCopyLobbyUrl}
              className={`btn-pop font-sans font-black text-xs px-4 py-2 rounded-xl transition-all ${
                lobbyCopied 
                  ? 'bg-emerald-500 text-white' 
                  : 'bg-yellow-400 text-indigo-950 hover:bg-yellow-300'
              }`}
            >
              {lobbyCopied ? 'Copied!' : 'Copy'}
            </button>
          </div>

          <div className="bg-rose-950/80 border-2 border-rose-800 rounded-2xl p-4 text-left max-w-md mx-auto space-y-2">
            <p className="text-amber-300 font-extrabold text-xs flex items-center gap-1.5">
              ⚠️ IMPORTANT PLAY GUIDELINES:
            </p>
            <p className="text-[11px] text-rose-200 leading-relaxed font-semibold">
              Do not copy the URL from the <strong>Browser Address Bar at the very top</strong> (<span className="underline">aistudio.google.com/...</span>). That is your private editor workspace link, and opening it will result in a <span className="text-white font-bold bg-rose-900 px-1 rounded">404 Page Not Found</span> error for your opponent.
            </p>
            <p className="text-[11px] text-emerald-300 leading-relaxed font-semibold">
              Always use the yellow <span className="text-emerald-200 font-extrabold">Copy</span> button above! This customized share link is safe, public, and can be accessed freely on any browser or device.
            </p>
          </div>

          <p className="text-[10px] text-indigo-250 animate-pulse font-extrabold uppercase tracking-wider">
            System will auto-detect once opponent enters the lobby...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-7xl mx-auto p-3 md:p-5 flex flex-col min-h-screen relative font-sans" id="game_board_viewport">
      
      {/* Floating Sparkle Particles */}
      <div className="fixed inset-0 pointer-events-none z-50 overflow-hidden">
        {particles.map(p => (
          <motion.div
            key={p.id}
            initial={{ opacity: 1, scale: 1.5, x: p.x, y: p.y }}
            animate={{ 
              opacity: 0, 
              scale: 0.2, 
              x: p.x + (Math.random() - 0.5) * 150, 
              y: p.y + (Math.random() - 0.5) * 150 - 40 
            }}
            transition={{ duration: 0.75, ease: 'easeOut' }}
            style={{ backgroundColor: p.color }}
            className="absolute w-3 h-3 rounded-full blur-[1px]"
          />
        ))}
      </div>

      {/* Top Controller Header */}
      <div className="flex flex-col sm:flex-row justify-between items-center bg-indigo-900/50 border-4 border-indigo-900 rounded-3xl p-4 shadow-[6px_6px_0px_#1e1b4b] mb-6 gap-3 text-white">
        <div className="flex items-center gap-3">
          <button 
            onClick={onExit}
            className="btn-pop px-4 py-2 rounded-2xl border-2 border-white/20 hover:border-white bg-indigo-950 hover:bg-indigo-900 transition-colors text-xs font-black cursor-pointer shadow-md"
            id="exit_btn"
          >
            ↩ Main Menu
          </button>
          <div className="h-6 w-[2px] bg-white/20" />
          <span className="text-sm font-display tracking-widest text-yellow-300">
            ROUND {roundNumber}
          </span>
        </div>

        {/* Current Round Status Ticker */}
        <div className="flex items-center gap-4">
          <div className="bg-yellow-400 border-2 border-indigo-955 text-indigo-950 px-4 py-2 rounded-2xl flex items-center gap-2 font-mono font-black shadow-inner">
            <Clock size={16} className="text-indigo-950 animate-spin" style={{ animationDuration: '4s' }} />
            <span className="text-sm tracking-wider">{secondsElapsed.toFixed(1)} SECONDS</span>
          </div>

          <button
            onClick={handleToggleMute}
            className="btn-pop p-2 border-2 border-white/20 rounded-2xl hover:bg-white/10 select-none cursor-pointer bg-indigo-950"
            id="toggle_mute_game"
          >
            {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
        </div>
      </div>

      {/* THREE SHEETS BOARD */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-stretch flex-grow mb-6 animate-fade-in" id="sheets_container">

        {/* PAPER 1: Player 1 Sheet */}
        <div 
          className={`relative border-4 rounded-3xl p-6 flex flex-col justify-start transition-all ${
            p1IsHunter 
              ? 'bg-stone-100/40 border-indigo-900/40 opacity-50' 
              : 'paper-sheet border-indigo-900'
          }`}
          id="p1_sheet"
        >
          {/* Notebook Red Margin line */}
          <div className="absolute left-6 top-0 bottom-0 w-[2.5px] bg-red-400 pointer-events-none" />

          <div className="pl-6 select-none text-stone-800">
            {/* Header / P1 Status */}
            <div className="flex justify-between items-start mb-4 border-b-2 border-indigo-900/10 pb-2">
              <div>
                <span className="text-[10px] uppercase font-black tracking-widest text-indigo-600 block">SHEET 1</span>
                <h3 className="text-lg font-display text-indigo-950 truncate max-w-[130px]">{p1State.name}</h3>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-stone-500 font-bold block">MARKED X</span>
                <span className="font-mono text-base font-black text-indigo-950">
                  {p1State.grid.filter(Boolean).length} / {cellsCount}
                </span>
              </div>
            </div>

            {/* Turn action indicator */}
            <div className="mb-4">
              {p1IsHunter ? (
                <div className="bg-amber-100 border-2 border-amber-405 text-amber-900 text-xs font-black py-1.5 px-3 rounded-xl flex items-center gap-1.5">
                  <Eye size={12} className="animate-pulse" />
                  <span>Currently Searching!</span>
                </div>
              ) : (
                <div className="bg-emerald-405 border-2 border-emerald-600 text-white text-xs font-black py-1.5 px-3 rounded-xl flex items-center gap-1.5 animate-bounce shadow">
                  <Zap size={12} className="animate-pulse" />
                  <span>TAP AS FAST AS YOU CAN!</span>
                </div>
              )}
            </div>

            {/* P1 Grid */}
            <div 
              style={{ gridTemplateColumns: `repeat(${config.gridSize}, minmax(0, 1fr))` }} 
              className="grid gap-2 mb-3"
            >
              {p1State.grid.map((marked, idx) => (
                <button
                  key={`p1-cell-${idx}`}
                  id={`p1-cell-${idx}`}
                  data-index={idx}
                  onClick={(e) => handleMarkCell(1, e)}
                  disabled={p1IsHunter || internalState !== 'PLAYING'}
                  className={`aspect-square border-2 border-dashed rounded-xl relative flex items-center justify-center transition-all ${
                    marked 
                      ? 'bg-emerald-100 border-emerald-555' 
                      : p1IsHunter 
                        ? 'bg-stone-50 border-stone-200 cursor-not-allowed opacity-50' 
                        : 'bg-white border-indigo-900/30 hover:border-indigo-900 hover:bg-indigo-50/25 active:scale-90 cursor-pointer shadow-[0_2px_0_rgba(0,0,0,0.1)]'
                  }`}
                  style={{ minHeight: '44px' }}
                >
                  <AnimatePresence>
                    {marked && (
                      <motion.div 
                        initial={{ scale: 0, rotate: -45 }}
                        animate={{ scale: [1.2, 1], rotate: 0 }}
                        exit={{ scale: 0 }}
                        className="text-emerald-600 font-display font-black text-2xl drop-shadow-[0_2px_0_white] select-none"
                      >
                        ✕
                      </motion.div>
                    )}
                  </AnimatePresence>
                </button>
              ))}
            </div>

            <div className="mt-4 bg-stone-50 border border-stone-200 p-3 rounded-2xl text-[10px] leading-relaxed font-bold text-stone-500">
              {p1IsHunter ? (
                <span>Focus on the central number board! Tap the target immediately to stop P2 from drawing.</span>
              ) : (
                internalState !== 'PLAYING' ? (
                  <span className="text-amber-600 animate-pulse block font-black">⏳ Waiting for {p2State.name} to start the search so you can cross out cells!</span>
                ) : (
                  <span className="text-emerald-700 animate-pulse">Cross out your cells as fast as possible while {p2State.name} is scanning for the number!</span>
                )
              )}
            </div>
          </div>
        </div>

        {/* PAPER 2 & 3 (MIDDLE): Number Board 1 to 100 */}
        <div className="lg:col-span-2 flex flex-col bg-indigo-950 border-4 border-indigo-900 rounded-3xl shadow-[8px_8px_0px_rgba(0,0,0,0.25)] overflow-hidden p-5" id="center_board_parent">
          {/* Target display container */}
          <div className="bg-indigo-900 border-4 border-indigo-850 rounded-2xl p-4 text-center mb-4 flex flex-col items-center justify-center relative shadow-inner">
            <span className="absolute top-2 left-3 bg-yellow-405 border-b-2 border-yellow-600 text-indigo-950 text-[10px] font-display px-2.5 py-0.5 rounded-full font-black shadow-sm">
              TARGET NUMBER
            </span>

            {targetSelectionActive ? (
              <div className="py-2 text-white">
                <p className="text-xs text-yellow-300 block mb-1 font-black">
                  Waiting for <strong>{markerName}</strong> to pick a secret, tricky target number...
                </p>
                <div className="flex gap-1.5 items-center justify-center text-yellow-400 text-xs">
                  <span className="animate-pulse">●</span>
                  <span className="animate-pulse" style={{ animationDelay: '0.2s' }}>●</span>
                  <span className="animate-pulse" style={{ animationDelay: '0.4s' }}>●</span>
                </div>
              </div>
            ) : isHandoverPhase ? (
              <div className="py-2 px-1 text-white">
                <span className="text-[10px] uppercase tracking-widest text-yellow-305 font-black block mb-1 animate-pulse">GET READY</span>
                <p className="text-sm font-display text-white mb-2">
                  Are you ready to seek the target number, {hunterName}?
                </p>
                {config.mode === 'VS_BOT' && activeHunter === 'P2' ? (
                  <div className="text-xs font-bold text-yellow-300 animate-pulse bg-indigo-950/40 p-2 px-4 rounded-xl border border-indigo-800/40 inline-block font-sans">
                    🤖 Computer preparing... Starting automatically
                  </div>
                ) : (
                  <button
                    onClick={triggerRoundPlay}
                    className="btn-pop bg-emerald-450 hover:bg-emerald-400 text-white text-xs font-black py-2.5 px-6 rounded-xl shadow-md border-b-4 border-emerald-750 transition-colors cursor-pointer"
                    id="verify_ready_btn"
                  >
                    I'm Ready, Start the Round!
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-center gap-4 py-1 text-white">
                <div className="text-left">
                  <span className="text-[10px] font-black text-indigo-200 uppercase block leading-none">Seeker ({hunterName})</span>
                  <p className="text-xs text-yellow-300 mt-1 font-bold">FIND THIS NUMBER IN THE CENTER:</p>
                </div>
                
                <motion.div 
                  initial={{ scale: 0.8 }}
                  animate={{ scale: [1, 1.15, 1] }}
                  transition={{ repeat: Infinity, duration: 1.5 }}
                  className="bg-yellow-400 text-indigo-950 w-16 h-16 rounded-2xl flex items-center justify-center text-3xl font-display shadow-[0_4px_0_#b45309] border-2 border-yellow-250 leading-none select-none"
                >
                  {targetNumber ?? '?'}
                </motion.div>
                
                {wrongClicksCount > 0 && (
                  <div className="text-xs bg-rose-500 border-2 border-rose-750 text-white font-black px-2.5 py-1.5 rounded-xl shadow">
                    ⚠️ Misses: {wrongClicksCount}x
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MAIN 100 INTERACTIVE BOARD */}
          <div 
            ref={centerBoardRef}
            className="border-4 rounded-2xl bg-indigo-900 border-indigo-850 p-4 relative flex-grow min-h-[380px] flex flex-col select-none"
          >
            {/* Overlay if not active hunting */}
            {internalState !== 'PLAYING' && !targetSelectionActive && (
              <div className="absolute inset-0 bg-indigo-950/95 z-20 flex flex-col items-center justify-center text-center p-6 rounded-2xl border-2 border-indigo-900 overflow-y-auto">
                {internalState === 'READY_TO_START' && (
                  <div className="space-y-4">
                    <span className="text-5xl animate-bounce block">🔍</span>
                    <h4 className="text-xl font-display text-yellow-300">
                      New Round Starting
                    </h4>
                    <p className="text-xs text-indigo-200 max-w-sm font-bold">
                      {p1IsHunter ? p1State.name : p2State.name} searches for the target number in the center, while {p1IsHunter ? p2State.name : p1State.name} works hard to cross out their sheet.
                    </p>
                    {isHandoverPhase && (
                      config.mode === 'VS_BOT' && activeHunter === 'P2' ? (
                        <div className="text-xs font-bold text-yellow-300 animate-pulse bg-indigo-900/60 py-3 px-6 rounded-2xl border-2 border-indigo-950/40 inline-block font-sans">
                          🤖 Computer scanning... Starting automatically
                        </div>
                      ) : (
                        <button
                          onClick={triggerRoundPlay}
                          className="btn-pop bg-yellow-400 text-indigo-950 font-display py-3 px-6 rounded-2xl shadow-[0_4px_0_#b45309] border-2 border-yellow-500 hover:bg-yellow-300 transition-all inline-flex items-center gap-2 text-sm cursor-pointer"
                          id="start_round_btn"
                        >
                          START HUNTING NOW
                          <ArrowRight size={16} className="stroke-[3]" />
                        </button>
                      )
                    )}
                  </div>
                )}

                {internalState === 'ROUND_END' && (
                  <div className="space-y-4 bg-indigo-900 border-4 border-indigo-850 p-6 rounded-2xl shadow-xl max-w-md w-full text-white animate-scale-up">
                    <span className="text-3xl text-yellow-300 block font-display">🎯 FOUND!</span>
                    <p className="text-sm font-bold">
                      {hunterName} found the number {targetNumber} in <span className="text-yellow-300 underline font-black">{secondsElapsed.toFixed(1)} seconds</span>!
                    </p>
                    <div className="text-xs text-indigo-100 space-y-2 bg-indigo-950 p-4 rounded-xl border-2 border-indigo-850 font-bold">
                      <p className="flex justify-between">
                        <span>📈 {p1State.name}:</span>
                        <span className="text-emerald-405">+{p1MarkedThisRound} X marks</span>
                      </p>
                      <p className="flex justify-between">
                        <span>📈 {p2State.name}:</span>
                        <span className="text-emerald-405">+{p2MarkedThisRound} X marks</span>
                      </p>
                    </div>
                    <button
                      onClick={proceedToNextRound}
                      className="btn-pop w-full bg-yellow-400 text-indigo-950 font-display py-3 px-4 rounded-xl shadow-[0_4px_0_#b45309] border-2 border-yellow-500 hover:bg-yellow-300 transition-colors inline-flex justify-center items-center gap-2 text-sm cursor-pointer"
                      id="proceed_round_btn"
                    >
                      CONTINUE & SWAP ROLES
                      <RefreshCw size={14} className="stroke-[2.5]" />
                    </button>
                  </div>
                )}

                {internalState === 'GAME_OVER' && (
                  <div className="flex flex-col lg:flex-row gap-6 items-stretch justify-center w-full max-w-3xl max-h-[85vh] overflow-y-auto p-2">
                    <div className="space-y-4 w-full lg:max-w-xs text-center text-white bg-indigo-900 border-4 border-indigo-850 p-6 rounded-2xl shadow-md flex flex-col justify-between shrink-0">
                      <div>
                        <span className="text-4xl animate-bounce block">🏆</span>
                        <h3 className="text-xl font-display text-yellow-300 mt-2">
                          GAME OVER
                        </h3>
                        <div className="bg-emerald-405 border-2 border-emerald-605 p-4 rounded-xl shadow-inner my-4">
                          <p className="text-[10px] text-emerald-100 font-bold uppercase tracking-widest mb-1">👑 ULTIMATE WINNER 👑</p>
                          <p className="text-base font-display text-white">{winnerName} 🎉</p>
                        </div>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button
                          onClick={handleResetMatch}
                          className="btn-pop flex-1 bg-yellow-400 text-indigo-950 text-xs font-display py-3 px-2 rounded-xl shadow-[0_4px_0_#b45309] border-2 border-yellow-500 hover:bg-yellow-300 cursor-pointer flex items-center justify-center gap-1"
                          id="replay_btn"
                        >
                          <RotateCcw size={12} />
                          Play Again
                        </button>
                        <button
                          onClick={onExit}
                          className="btn-pop flex-1 bg-indigo-950 text-indigo-200 hover:text-white text-xs font-display py-3 px-2 rounded-xl border-2 border-indigo-800 cursor-pointer"
                          id="exit_over_btn"
                        >
                          Exit
                        </button>
                      </div>
                    </div>
                    
                    <div className="w-full max-w-sm text-left">
                      <Leaderboard />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Target selection instructions overlay */}
            {targetSelectionActive && (
              <div className="bg-yellow-400 text-indigo-950 border-2 border-yellow-500 p-2.5 text-center rounded-xl text-xs font-black mb-3 select-none">
                <span>🤔</span> {markerName}, tap a secret number to set as the target for {hunterName}!
              </div>
            )}

            {/* HUNT BOARD GRID (Exactly 70 elements: 7 columns x 10 rows, fully visible on one screen without scrolling) */}
            <div className="grid grid-cols-7 gap-1.5" id="numbers_board">
              {boardNumbers.map((num, idx) => {
                const isTarget = num === targetNumber;
                const isUsed = usedNumbers.includes(num);
                const isBotScanning = idx === botScanningIndex;

                let btnClass = "bg-indigo-950 border border-indigo-850 text-indigo-100 hover:bg-indigo-900 hover:border-indigo-700 active:scale-95 font-black";

                if (isUsed) {
                  btnClass = "bg-indigo-950/20 border border-dashed border-indigo-950/40 text-indigo-400/30 cursor-not-allowed line-through";
                } else if (isBotScanning) {
                  btnClass = "bg-rose-500 border border-rose-400 text-white transition-all scale-105 duration-100 font-extrabold animate-pulse pointer-events-none";
                }

                return (
                  <button
                    key={`num-${num}`}
                    disabled={
                      isUsed || 
                      (internalState !== 'PLAYING' && !targetSelectionActive) ||
                      (config.mode === 'VS_BOT' && activeHunter === 'P2' && internalState === 'PLAYING') // Disable human clicking when bot is searching
                    }
                    onClick={() => {
                      if (targetSelectionActive) {
                        handleManualTargetSelect(num);
                      } else {
                        handleFinderSuccess(num);
                      }
                    }}
                    className={`aspect-square rounded-xl flex items-center justify-center font-black transition-all focus:outline-none cursor-pointer p-0 select-none ${btnClass}`}
                    style={{ fontSize: 'min(4.5vw, 18px)' }}
                    title={isUsed ? "Already Used" : undefined}
                  >
                    {isUsed ? '✓' : num}
                  </button>
                );
              })}
            </div>
            
            <div className="mt-auto pt-3 border-t border-indigo-850 flex justify-between items-center text-[10px] text-indigo-200">
              <span>💡 Find and tap the matching target number!</span>
              {config.mode === 'VS_BOT' && activeHunter === 'P2' && (
                <span className="font-bold text-yellow-600 animate-pulse">💻 Bot is scanning the target number...</span>
              )}
            </div>
          </div>
        </div>

        {/* PAPER 3: Player 2 Sheet */}
        <div 
          className={`relative border-4 rounded-3xl p-6 flex flex-col justify-start transition-all ${
            p2IsHunter 
              ? 'bg-stone-100/40 border-indigo-900/40 opacity-50' 
              : 'paper-sheet border-indigo-900 shadow-lg'
          }`}
          id="p2_sheet"
        >
          {/* Notebook Red Margin line */}
          <div className="absolute left-6 top-0 bottom-0 w-[2.5px] bg-red-405 pointer-events-none" />

          <div className="pl-6 select-none text-stone-800">
            {/* Header / P2 Status */}
            <div className="flex justify-between items-start mb-4 border-b-2 border-indigo-900/10 pb-2">
              <div>
                <span className="text-[10px] uppercase font-black tracking-widest text-indigo-600 block">SHEET 2</span>
                <h3 className="text-lg font-display text-indigo-950 truncate max-w-[130px]">{p2State.name}</h3>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-stone-500 font-bold block">MARKED X</span>
                <span className="font-mono text-base font-black text-indigo-950">
                  {p2State.grid.filter(Boolean).length} / {cellsCount}
                </span>
              </div>
            </div>

            {/* Turn action indicator */}
            <div className="mb-4">
              {p2IsHunter ? (
                <div className="bg-amber-100 border-2 border-amber-405 text-amber-900 text-xs font-black py-1.5 px-3 rounded-xl flex items-center gap-1.5">
                  <Eye size={12} className="animate-pulse" />
                  <span>Currently Searching!</span>
                </div>
              ) : (
                <div className="bg-emerald-405 border-2 border-emerald-600 text-white text-xs font-black py-1.5 px-3 rounded-xl flex items-center gap-1.5 animate-bounce shadow">
                  <Zap size={12} className="animate-pulse" />
                  <span>TAP AS FAST AS YOU CAN!</span>
                </div>
              )}
            </div>

            {/* P2 Grid */}
            <div 
              style={{ gridTemplateColumns: `repeat(${config.gridSize}, minmax(0, 1fr))` }} 
              className="grid gap-2 mb-3"
            >
              {p2State.grid.map((marked, idx) => (
                <button
                  key={`p2-cell-${idx}`}
                  id={`p2-cell-${idx}`}
                  data-index={idx}
                  onClick={(e) => handleMarkCell(2, e)}
                  disabled={p2IsHunter || internalState !== 'PLAYING'}
                  className={`aspect-square border-2 border-dashed rounded-xl relative flex items-center justify-center transition-all ${
                    marked 
                      ? 'bg-emerald-100 border-emerald-555' 
                      : p2IsHunter 
                        ? 'bg-stone-50 border-stone-200 cursor-not-allowed opacity-50' 
                        : 'bg-white border-indigo-900/30 hover:border-indigo-900 hover:bg-indigo-50/25 active:scale-90 cursor-pointer shadow-[0_2px_0_rgba(0,0,0,0.1)]'
                  }`}
                  style={{ minHeight: '44px' }}
                >
                  <AnimatePresence>
                    {marked && (
                      <motion.div 
                        initial={{ scale: 0, rotate: -45 }}
                        animate={{ scale: [1.2, 1], rotate: 0 }}
                        exit={{ scale: 0 }}
                        className="text-emerald-600 font-display font-black text-2xl drop-shadow-[0_2px_0_white] select-none"
                      >
                        ✕
                      </motion.div>
                    )}
                  </AnimatePresence>
                </button>
              ))}
            </div>

            <div className="mt-4 bg-stone-50 border border-stone-200 p-3 rounded-2xl text-[10px] leading-relaxed font-bold text-stone-500">
              {p2IsHunter ? (
                <span>Keep eyes locked on the central board! Locate the target fast to interrupt your opponent&apos;s drawing!</span>
              ) : (
                config.mode === 'VS_BOT' ? (
                  internalState !== 'PLAYING' ? (
                    <span className="text-amber-600 animate-pulse font-black block">⏳ Waiting for setup to start auto-drawing cells...</span>
                  ) : (
                    <span className="text-yellow-600 animate-pulse font-black block">🤖 Computer is drawing cells automatically! Find your target now!</span>
                  )
                ) : (
                  internalState !== 'PLAYING' ? (
                    <span className="text-amber-600 animate-pulse block font-black">⏳ Waiting for {p1State.name} to start searching so you can cross out cells!</span>
                  ) : (
                    <span className="text-emerald-700 animate-pulse">Cross out your cells as fast as possible while {p1State.name} is scanning for the number!</span>
                  )
                )
              )}
            </div>
          </div>
        </div>

      </div>

      {/* Decorative footer elements */}
      <footer className="mt-6 border-t-2 border-indigo-900/10 pt-4 pb-2 text-center text-xs text-indigo-900/40 font-bold" id="game_board_footer">
        Cross Numbers &copy; 2026 &bull; Crafted for ultimate split-second duels!
      </footer>
    </div>
  );
}
