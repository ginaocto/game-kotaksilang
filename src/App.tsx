/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { GameConfig } from './types';
import MainMenu from './components/MainMenu';
import GameBoard from './components/GameBoard';
import { motion, AnimatePresence } from 'motion/react';
import { gameAudio } from './utils/audio';

export default function App() {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [config, setConfig] = useState<GameConfig | null>(null);

  const handleStartGame = (newConfig: GameConfig) => {
    setConfig(newConfig);
    setIsPlaying(true);
  };

  const handleExitGame = () => {
    gameAudio.playWhistle();
    setIsPlaying(false);
  };

  return (
    <div className="min-h-screen w-full bg-stone-100 dark:bg-stone-950 flex flex-col items-center justify-start py-6 font-sans relative" id="app_root">
      
      {/* Decorative desktop-first table textures */}
      <div className="absolute inset-0 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#2d3748_1.5px,transparent_1.5px)] [background-size:20px_20px] opacity-40 pointer-events-none z-0" />

      <main className="w-full h-full z-10 flex flex-col items-center flex-grow">
        <AnimatePresence mode="wait">
          {!isPlaying ? (
            <motion.div
              key="main-menu"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.3 }}
              className="w-full flex-grow flex items-center justify-center p-2"
            >
              <MainMenu onStart={handleStartGame} />
            </motion.div>
          ) : (
            config && (
              <motion.div
                key="game-board"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.3 }}
                className="w-full flex-grow flex flex-col"
              >
                <GameBoard config={config} onExit={handleExitGame} />
              </motion.div>
            )
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
