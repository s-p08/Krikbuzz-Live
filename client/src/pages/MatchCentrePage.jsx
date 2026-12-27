import { useState } from 'react';
import { AskMatchPanel } from '../components/AskMatch.jsx';
import { CommentaryFeed } from '../components/BallFeed.jsx';
import { FanChatPanel } from '../components/FanChat.jsx';
import { LeaderboardPanel } from '../components/Leaderboard.jsx';
import { PredictionPanel } from '../components/Predictions.jsx';
import { RecentDeliveries } from '../components/RecentDeliveries.jsx';
import { Scoreboard } from '../components/Scoreboard.jsx';
import { ErrorBanner } from '../components/ui/StateViews.jsx';

const MOBILE_TABS = [
  { id: 'feed', label: 'Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask AI' },
];

export function MatchCentrePage({
  matchId,
  match,
  matchLoading,
  matchError,
  onRetryMatch,
  ws,
  chatMessages,
  chatLoading,
  chatError,
  onRetryChat,
  onChatSent,
  leaderboard,
  leaderboardLoading,
  leaderboardError,
  onRetryLeaderboard,
  navigate,
}) {
  const [mobileTab, setMobileTab] = useState('feed');

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:space-y-5 sm:px-5 sm:py-6 lg:px-6">
      {/* Connection / offline / error status banners */}
      {!ws.isOnline && (
        <ErrorBanner
          tone="error"
          message="You appear to be offline. Live updates will resume automatically when your connection returns."
        />
      )}
      {ws.isOnline && ws.status === 'reconnecting' && (
        <ErrorBanner
          tone="warning"
          message={`Live stream interrupted — reconnecting (attempt #${ws.reconnectAttempt || 1}). Missed balls will replay automatically in sequence.`}
          onRetry={ws.reconnectNow}
        />
      )}
      {ws.isOnline && ws.status === 'error' && ws.error && (
        <ErrorBanner message={ws.error} onRetry={ws.reconnectNow} />
      )}
      {matchError && (
        <ErrorBanner message={matchError} onRetry={onRetryMatch} />
      )}

      {/* Always-visible hero scoreboard & recent deliveries */}
      <Scoreboard
        match={match}
        latestBall={ws.latestBall}
        loading={matchLoading}
      />
      <RecentDeliveries balls={ws.balls} />

      {/* Mobile section switcher (< lg) */}
      <div
        className="grid grid-cols-4 gap-1.5 rounded-xl border border-[#1b2f52] bg-[#0a1426] p-1 lg:hidden"
        role="tablist"
        aria-label="Match centre sections"
      >
        {MOBILE_TABS.map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobileTab(tab.id)}
              className={`cursor-pointer rounded-lg py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-blue-600 text-white shadow-[0_0_12px_rgba(37,99,235,0.35)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop 12-col broadcast layout + responsive mobile tab visibility */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        {/* Left/Center column: Commentary + Predictions & Leaderboard */}
        <div className="space-y-4 sm:space-y-5 lg:col-span-7 xl:col-span-8">
          <div className={mobileTab === 'feed' ? 'block' : 'hidden lg:block'}>
            <CommentaryFeed balls={ws.balls} loading={matchLoading} />
          </div>

          <div
            className={`grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 ${
              mobileTab === 'predict' ? 'grid' : 'hidden lg:grid'
            }`}
          >
            <PredictionPanel
              matchId={matchId}
              match={match}
              latestBall={ws.latestBall}
              navigate={navigate}
            />
            <LeaderboardPanel
              rows={leaderboard}
              loading={leaderboardLoading}
              error={leaderboardError}
              onRetry={onRetryLeaderboard}
            />
          </div>
        </div>

        {/* Right rail: Fan Chat + Ask the Match AI */}
        <div className="flex flex-col gap-4 sm:gap-5 lg:col-span-5 xl:col-span-4">
          <div
            className={
              mobileTab === 'chat'
                ? 'block lg:flex lg:flex-1 lg:flex-col'
                : 'hidden lg:flex lg:flex-1 lg:flex-col'
            }
          >
            <FanChatPanel
              matchId={matchId}
              messages={chatMessages}
              loading={chatLoading}
              loadError={chatError}
              onRetry={onRetryChat}
              onMessageSent={onChatSent}
              navigate={navigate}
            />
          </div>

          <div className={mobileTab === 'ask' ? 'block' : 'hidden lg:block'}>
            <AskMatchPanel matchId={matchId} />
          </div>
        </div>
      </div>
    </div>
  );
}
