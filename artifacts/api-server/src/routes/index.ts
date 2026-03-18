import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import departmentsRouter from "./departments";
import documentsRouter from "./documents";
import objectivesRouter from "./objectives";
import openaiRouter from "./openai";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(departmentsRouter);
router.use(documentsRouter);
router.use(objectivesRouter);
router.use(openaiRouter);

export default router;
