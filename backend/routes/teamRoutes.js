const express = require('express');
const router = express.Router();
const { createTeam, getTeams, deleteTeam, addTeamMember } = require('../controllers/teamController');
const { protect } = require('../middlewares/authMiddleware');
const { getTeamBoard } = require('../controllers/kanbanController');
const { listShareLinks, createShareLink, revokeShareLink } = require('../controllers/shareLinkController');
const { getWorkload } = require('../controllers/workloadController');
const {
  getMembersForTeam,
  changeMemberRole,
  removeMember,
  leaveTeam,
  transferOwnership,
  getAuditLogs,
} = require('../controllers/teamController');

router.use(protect); 

router.post('/', createTeam);
router.post('/:teamId/members', addTeamMember);
router.get('/', getTeams);
router.get('/:teamId/members', getMembersForTeam);
router.patch('/:teamId/members/:memberUserId/role', changeMemberRole);
router.delete('/:teamId/members/:memberUserId', removeMember);
router.post('/:teamId/leave', leaveTeam);
router.post('/:teamId/transfer-ownership', transferOwnership);
router.get('/:teamId/audit-logs', getAuditLogs);
router.get('/:teamId/tasks', getTeamBoard);
router.get('/:teamId/share-links', listShareLinks);
router.get('/:teamId/workload', getWorkload);
router.post('/:teamId/share-links', createShareLink);
router.delete('/:teamId/share-links/:linkId', revokeShareLink);
router.delete('/:id', deleteTeam);


module.exports = router;