const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(
  /\/+$/,
  ''
);

export const apiRequest = async (path, options = {}) => {
  const { token, headers = {}, ...rest } = options;
  const finalHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };

  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...rest,
      headers: finalHeaders,
    });
  } catch {
    const networkErr = new Error(
      'Unable to reach the server. Check your connection and try again.'
    );
    networkErr.status = 0;
    networkErr.code = 'NETWORK_ERROR';
    throw networkErr;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      data?.error?.message ?? `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = data?.error?.code ?? 'REQUEST_FAILED';
    error.details = data?.error?.details;
    const retryAfter = response.headers.get('retry-after');
    if (retryAfter) {
      error.retryAfter = Number.parseInt(retryAfter, 10) || 1;
    }
    throw error;
  }

  return data;
};

// Health
export const checkHealth = () => apiRequest('/api/health');

// Auth
export const signupRequest = ({ name, email, password }) =>
  apiRequest('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });

export const loginRequest = ({ email, password }) =>
  apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });

// Matches & Balls
export const listMatches = () => apiRequest('/api/matches');

export const getMatchBalls = (matchId, since = 0) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);

// Predictions & Leaderboard
export const placePrediction = ({ matchId, innings, over, bucket, token }) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
    method: 'POST',
    token,
    body: JSON.stringify({ innings, over, bucket }),
  });

export const getLeaderboard = (matchId) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);

// Fan Chat
export const getChatMessages = (matchId) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`);

export const sendChatMessage = ({ matchId, text, token }) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
    method: 'POST',
    token,
    body: JSON.stringify({ text }),
  });

// Ask the Match AI
export const askMatchQuestion = ({ matchId, question }) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });

// Admin Simulation
export const simulateMatch = ({ matchId, count = 1, token }) =>
  apiRequest(`/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    token,
    body: JSON.stringify({ count }),
  });
