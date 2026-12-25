const { z } = require('zod');

const taskSchema = z.object({
  title: z.string().trim().min(2, "Title is too short").max(255),
  description: z.string().optional(),
  team_id: z.string().uuid("Invalid team ID"),
  assignee_id: z.string().optional().nullable(), 
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const taskUpdateSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  description: z.string().max(10000).transform((value) => value.trim()).optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  assignee_id: z.string().uuid().nullable().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).strict();

module.exports = { taskSchema, taskUpdateSchema };