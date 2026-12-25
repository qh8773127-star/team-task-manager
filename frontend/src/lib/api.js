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
  board: (teamId, params, signal) => api.get(`/teams/${teamId}/tasks`, { params, signal }),
  workload: (teamId, params) => api.get(`/teams/${teamId}/workload`, { params }),
  membersV2: (teamId) => api.get(`/teams/${teamId}/members`),
  changeRole: (teamId, memberUserId, role) => api.patch(`/teams/${teamId}/members/${memberUserId}/role`, { role }),
  removeMemberV2: (teamId, memberUserId, unassignOpenTasks) => api.delete(`/teams/${teamId}/members/${memberUserId}`, { params: { unassignOpenTasks } }),
  leaveTeam: (teamId, unassignOpenTasks) => api.post(`/teams/${teamId}/leave`, { unassignOpenTasks }),
  transferOwnership: (teamId, data) => api.post(`/teams/${teamId}/transfer-ownership`, data),
  auditLogs: (teamId, params) => api.get(`/teams/${teamId}/audit-logs`, { params }),
};

export const taskApi = {
  my: (params, signal) => api.get("/tasks/my", { params, signal }),
  get: (taskId) => api.get(`/tasks/${taskId}`),
  getByTeam: (teamId) => api.get(`/tasks?team_id=${teamId}`),
  create: (data) => api.post("/tasks", data),
  updateStatus: (taskId, status) => api.put(`/tasks/${taskId}`, { status }),
  delete: (taskId) => api.delete(`/tasks/${taskId}`),
  update: (taskId, data) => api.put(`/tasks/${taskId}`, data),
  timeline: (taskId, params) => api.get(`/tasks/${taskId}/timeline`, { params }),
  createComment: (taskId, data) => api.post(`/tasks/${taskId}/comments`, data),
  updateComment: (taskId, commentId, body) => api.patch(`/tasks/${taskId}/comments/${commentId}`, { body }),
  deleteComment: (taskId, commentId) => api.delete(`/tasks/${taskId}/comments/${commentId}`),
  move: (taskId, data) => api.patch(`/tasks/${taskId}/move`, data),
  block: (taskId, data) => api.patch(`/tasks/${taskId}/block`, data),
  subtasks: (taskId) => api.get(`/tasks/${taskId}/subtasks`),
  createSubtask: (taskId, data) => api.post(`/tasks/${taskId}/subtasks`, data),
  updateSubtask: (taskId, subtaskId, data) => api.patch(`/tasks/${taskId}/subtasks/${subtaskId}`, data),
  moveSubtask: (taskId, subtaskId, data) => api.patch(`/tasks/${taskId}/subtasks/${subtaskId}/move`, data),
  deleteSubtask: (taskId, subtaskId) => api.delete(`/tasks/${taskId}/subtasks/${subtaskId}`),
  links: (taskId) => api.get(`/tasks/${taskId}/links`),
  createLink: (taskId, data) => api.post(`/tasks/${taskId}/links`, data),
  deleteLink: (taskId, linkId) => api.delete(`/tasks/${taskId}/links/${linkId}`),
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

export const shareLinkApi = {
  list: (teamId) => api.get(`/teams/${teamId}/share-links`),
  create: (teamId, data) => api.post(`/teams/${teamId}/share-links`, data),
  revoke: (teamId, linkId) => api.delete(`/teams/${teamId}/share-links/${linkId}`),
};
