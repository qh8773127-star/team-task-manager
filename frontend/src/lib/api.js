import api from "./axios";
export const authApi = {
  login: (data) => api.post("/auth/login", data),
  register: (data) => api.post("/auth/register", data),
  logout: () => api.post("/auth/logout"),
  getUsers: () => api.get("/auth/users"),
};
export const teamApi = {
  getAll: () => api.get("/teams"),
  create: (data) => api.post("/teams", data),
  delete: (teamId) => api.delete(`/teams/${teamId}`),
  addMember: (teamId, email) => api.post(`/teams/${teamId}/members`, { email }),
  getTeamMembers: (teamId) => api.get(`/teams/${teamId}/members`),
  removeMember: (teamId, userId) => api.delete(`/teams/${teamId}/members/${userId}`),
};

export const taskApi = {
  getByTeam: (teamId) => api.get(`/tasks?team_id=${teamId}`),
  create: (data) => api.post("/tasks", data),
  updateStatus: (taskId, status) => api.put(`/tasks/${taskId}`, { status }),
  delete: (taskId) => api.delete(`/tasks/${taskId}`),
};

export const inviteApi = {
  create: (teamId, data) => api.post(`/teams/${teamId}/invites`, data),
  listTeam: (teamId, params) => api.get(`/teams/${teamId}/invites`, { params }),
  revoke: (teamId, inviteId) => api.delete(`/teams/${teamId}/invites/${inviteId}`),
  myInvites: () => api.get("/invites/me"),
  preview: (token) => api.get("/invites/by-token", { params: { token } }),
  accept: (inviteId) => api.post(`/invites/${inviteId}/accept`),
  reject: (inviteId) => api.post(`/invites/${inviteId}/reject`),
  resend: (teamId, inviteId) => api.post(`/teams/${teamId}/invites/${inviteId}/resend`),
};

export const notificationApi = {
  list: (params) => api.get("/notifications", { params }),
  markRead: (id) => api.patch(`/notifications/${id}/read`),
  markAllRead: () => api.patch("/notifications/read-all"),
};
