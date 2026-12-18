/**
 * Auth controller — HTTP only: reads validated input/cookies, delegates to
 * authService, sets/clears the httpOnly refresh cookie, and sends JSON.
 */
import { CookieOptions, Request, Response } from 'express';
import { env } from '../../config/env';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { authService } from './auth.service';
import { LoginBodyInput, RegisterBodyInput } from './auth.validation';

export const REFRESH_COOKIE_NAME = 'refreshToken';

function getRefreshCookieOptions(): CookieOptions {
  const isSecure =
    env.COOKIE_SECURE === 'auto'
      ? env.NODE_ENV !== 'development'
      : env.COOKIE_SECURE === 'true';
  return {
    httpOnly: true,
    // Set Secure in test & production so cookies require HTTPS; local HTTP dev/docker can override COOKIE_SECURE=false.
    secure: isSecure,
    sameSite: env.NODE_ENV === 'production' && isSecure ? 'none' : 'strict',
    path: '/api/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  };
}

function getClearCookieOptions(): CookieOptions {
  const opts = getRefreshCookieOptions();
  delete opts.maxAge;
  return opts;
}

export const authController = {
  register: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { accessToken, refreshToken, user } = await authService.register(
      req.body as RegisterBodyInput,
    );

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

    const response: ApiResponse = {
      success: true,
      data: { accessToken, user },
      message: 'Registration successful',
    };
    res.status(201).json(response);
  }),

  login: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { accessToken, refreshToken, user } = await authService.login(
      req.body as LoginBodyInput,
    );

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

    const response: ApiResponse = {
      success: true,
      data: { accessToken, user },
      message: 'Login successful',
    };
    res.status(200).json(response);
  }),

  refresh: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const rawCookie = (req.cookies as Record<string, string | undefined> | undefined)?.[
      REFRESH_COOKIE_NAME
    ];

    try {
      const { accessToken, refreshToken, user } = await authService.refresh(rawCookie);
      res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

      const response: ApiResponse = {
        success: true,
        data: { accessToken, user },
        message: 'Token refreshed',
      };
      res.status(200).json(response);
    } catch (err) {
      res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());
      throw err;
    }
  }),

  logout: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const rawCookie = (req.cookies as Record<string, string | undefined> | undefined)?.[
      REFRESH_COOKIE_NAME
    ];
    await authService.logout(rawCookie);
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    const response: ApiResponse = {
      success: true,
      message: 'Logged out',
    };
    res.status(200).json(response);
  }),

  logoutAll: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    await authService.logoutAll(req.user!.sub);
    res.clearCookie(REFRESH_COOKIE_NAME, getClearCookieOptions());

    const response: ApiResponse = {
      success: true,
      message: 'Logged out from all devices',
    };
    res.status(200).json(response);
  }),
};
