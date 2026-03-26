import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import departmentsRouter from "./departments";
import documentsRouter from "./documents";
import objectivesRouter from "./objectives";
import openaiRouter from "./openai";
import feedRouter from "./feed";
import storageRouter from "./storage";
import activityLogsRouter from "./activityLogs";
import recognitionsRouter from "./recognitions";
import shopRouter from "./shop";
import kpiTasksRouter from "./kpiTasks";
import hrRouter from "./hr";
import hrOpsRouter from "./hr-ops";
import campaignsRouter from "./campaigns";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(departmentsRouter);
router.use(documentsRouter);
router.use(objectivesRouter);
router.use(openaiRouter);
router.use(feedRouter);
router.use(storageRouter);
router.use(activityLogsRouter);
router.use(recognitionsRouter);
router.use(shopRouter);
router.use(kpiTasksRouter);
router.use(hrRouter);
router.use(hrOpsRouter);
router.use(campaignsRouter);

export default router;
