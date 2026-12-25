const express = require('express');
const router = express.Router();
const { createTeam, getTeams, deleteTeam, getTeamMembers, addTeamMember, removeTeamMember} = require('../controllers/teamController');
const { protect } = require('../middlewares/authMiddleware');
const { getTeamBoard } = require('../controllers/kanbanController');
const { listShareLinks, createShareLink, revokeShareLink } = require('../controllers/shareLinkController');
const { getWorkload } = require('../controllers/workloadController');

router.use(protect); 

router.post('/', createTeam);
router.post('/:teamId/members', addTeamMember);
router.get('/', getTeams);
router.get('/:teamId/members', getTeamMembers);
router.get('/:teamId/tasks', getTeamBoard);
router.get('/:teamId/share-links', listShareLinks);
router.get('/:teamId/workload', getWorkload);
router.post('/:teamId/share-links', createShareLink);
router.delete('/:teamId/share-links/:linkId', revokeShareLink);
router.delete('/:id', deleteTeam);
router.delete('/:teamId/members/:userId', removeTeamMember);


module.exports = router;