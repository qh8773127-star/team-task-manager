const express = require('express');
const router = express.Router();
const { createTask, getTasks, getTask, updateTask, deleteTask } = require('../controllers/taskController');
const { protect } = require('../middlewares/authMiddleware');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { createComment, updateComment, deleteComment, timeline } = require('../controllers/taskCommentsController');
const { getMyTasks } = require('../controllers/myTasksController');
const { setTaskBlock, getSubtasks, createSubtask, updateSubtask, moveSubtask, deleteSubtask } = require('../controllers/taskChecklistController');
const { listLinks, createLink, deleteLink } = require('../controllers/taskLinkController');
const { moveTask } = require('../controllers/kanbanController');

router.use(protect); 

const commentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
});

router.post('/', createTask);
router.get('/', getTasks);
router.get('/my', getMyTasks);
router.patch('/:taskId/move', moveTask);
router.patch('/:taskId/block', setTaskBlock);
router.get('/:taskId/subtasks', getSubtasks);
router.post('/:taskId/subtasks', createSubtask);
router.patch('/:taskId/subtasks/:subtaskId/move', moveSubtask);
router.patch('/:taskId/subtasks/:subtaskId', updateSubtask);
router.delete('/:taskId/subtasks/:subtaskId', deleteSubtask);
router.get('/:taskId/links', listLinks);
router.post('/:taskId/links', createLink);
router.delete('/:taskId/links/:linkId', deleteLink);
router.get('/:id', getTask);
router.put('/:id', updateTask);
router.delete('/:id', deleteTask);
router.get('/:taskId/timeline', timeline);
router.post('/:taskId/comments', commentLimiter, createComment);
router.patch('/:taskId/comments/:commentId', updateComment);
router.delete('/:taskId/comments/:commentId', deleteComment);

module.exports = router;