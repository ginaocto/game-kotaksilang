export type GameMode = 'VS_BOT' | 'ONLINE';
export type BotDifficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type TargetRule = 'AUTO' | 'MANUAL';

export interface GameConfig {
  player1Name: string;
  player2Name: string;
  mode: GameMode;
  botDifficulty: BotDifficulty;
  targetRule: TargetRule;
  gridSize: number; // e.g. 5 for 5x5 grid
  shuffleEveryRound: boolean;
  onlineRoomId?: string;
  onlinePlayerRole?: 'P1' | 'P2';
}

export type GameState = 
  | 'MENU' 
  | 'CHOOSE_NUMBER'  // Phase where opponent chooses target number manually
  | 'READY_TO_START' // Handover state or ready prompt
  | 'PLAYING' 
  | 'ROUND_END' 
  | 'GAME_OVER';

export interface PlayerState {
  name: string;
  grid: boolean[]; // flat array of size gridSize * gridSize, true if marked 'X'
}
