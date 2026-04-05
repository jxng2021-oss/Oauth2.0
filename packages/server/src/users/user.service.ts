import bcrypt from "bcrypt"
import { userRepository } from "./user.repository"
import { AppError } from "../middleware/error.middleware"
import { prisma } from "../lib/prisma"
import type { User } from "../generated/prisma/client"

const SALT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 30;

