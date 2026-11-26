import React, { createContext, useContext, useEffect, useState } from 'react';

import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

import { setupFCM, listenForTokenRefresh } from '../services/fcmService';

import { Config } from 'react-native-config';

const API_URL = Config.API_URL;

// =====================================================
// AUTH CONTEXT TYPE
// =====================================================

type AuthContextType = {
  isAuthenticated: boolean;
  mustChangePassword: boolean;
  loading: boolean;
  login: (token: string) => Promise<void>;
  logout: () => Promise<void>;
  completePasswordChange: (newToken: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// =====================================================
// AUTH PROVIDER
// =====================================================

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [loading, setLoading] = useState(true);

  // =====================================================
  // GET AUTHENTICATED USER
  // =====================================================

  const getAuthenticatedUser = async (token: string) => {
    const response = await axios.get(`${API_URL}/api/auth/me`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    return (
      response.data?.user ??
      response.data?.data?.user ??
      response.data?.data ??
      response.data
    );
  };

  // =====================================================
  // CLEAR LOCAL SESSION
  // =====================================================

  const clearLocalSession = async () => {
    await AsyncStorage.removeItem('token');
    await AsyncStorage.removeItem('user');

    setIsAuthenticated(false);
    setMustChangePassword(false);
  };

  // =====================================================
  // VALIDATE SAVED SESSION ON APP STARTUP
  // =====================================================

  useEffect(() => {
    let mounted = true;

    const checkAuth = async () => {
      try {
        const token = await AsyncStorage.getItem('token');

        if (!token) {
          if (mounted) {
            setIsAuthenticated(false);
            setMustChangePassword(false);
          }

          return;
        }

        const user = await getAuthenticatedUser(token);

        // Save the latest user information.
        await AsyncStorage.setItem('user', JSON.stringify(user));

        if (mounted) {
          setIsAuthenticated(true);

          setMustChangePassword(user?.mustChangePassword === true);
        }
      } catch (error) {
        // The session is invalid, expired, revoked,
        // or its user was deleted.

        await AsyncStorage.removeItem('token');
        await AsyncStorage.removeItem('user');

        if (mounted) {
          setIsAuthenticated(false);
          setMustChangePassword(false);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void checkAuth();

    return () => {
      mounted = false;
    };
  }, []);

  // =====================================================
  // LOGIN
  // =====================================================

  const login = async (token: string) => {
    // Verify the token with the backend before saving it.
    const user = await getAuthenticatedUser(token);

    await AsyncStorage.setItem('token', token);
    await AsyncStorage.setItem('user', JSON.stringify(user));

    setMustChangePassword(user?.mustChangePassword === true);

    setIsAuthenticated(true);
  };

  // =====================================================
  // FCM REGISTRATION
  //
  // Register FCM only when the user is authenticated
  // and has completed the mandatory password change.
  // =====================================================

  useEffect(() => {
    if (!isAuthenticated || mustChangePassword) {
      return;
    }

    void setupFCM();

    return listenForTokenRefresh();
  }, [isAuthenticated, mustChangePassword]);

  // =====================================================
  // AXIOS RESPONSE INTERCEPTOR
  //
  // 401: Invalid, expired, revoked or changed session.
  //
  // 403 PASSWORD_CHANGE_REQUIRED:
  // User must complete the mandatory password change.
  // =====================================================

  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,

      async error => {
        const url: string = error?.config?.url ?? '';

        if (
          error?.response?.status === 401 &&
          url.startsWith(String(API_URL)) &&
          !url.endsWith('/api/auth/login')
        ) {
          await clearLocalSession();
        }

        if (
          error?.response?.status === 403 &&
          error?.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED'
        ) {
          setMustChangePassword(true);
        }

        return Promise.reject(error);
      },
    );

    return () => {
      axios.interceptors.response.eject(interceptor);
    };
  }, []);

  // =====================================================
  // COMPLETE INITIAL PASSWORD CHANGE
  //
  // The backend must return a replacement JWT because
  // the old token is invalidated after the password change.
  //
  // Validate the replacement token, save the updated user,
  // and keep the user authenticated.
  // =====================================================

  const completePasswordChange = async (newToken: string) => {
    if (!newToken || typeof newToken !== 'string') {
      throw new Error(
        'A valid replacement authentication token was not provided.',
      );
    }

    // Verify the replacement token and fetch updated user details.
    const user = await getAuthenticatedUser(newToken);

    // Do not unlock the application if the backend still
    // reports that a password change is required.
    if (user?.mustChangePassword === true) {
      throw new Error('Password change has not been completed on the server.');
    }

    // Save the replacement token and updated user.
    await AsyncStorage.setItem('token', newToken);
    await AsyncStorage.setItem('user', JSON.stringify(user));

    // Keep the user logged in and unlock the application.
    setMustChangePassword(false);
    setIsAuthenticated(true);
  };

  // =====================================================
  // LOGOUT
  //
  // Revoke the server session and clear the backend
  // FCM token. The local session is always cleared,
  // even if the server cannot be reached.
  // =====================================================

  const logout = async () => {
    const token = await AsyncStorage.getItem('token');

    try {
      if (token) {
        await axios.post(
          `${API_URL}/api/auth/logout`,
          {},
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            timeout: 10000,
          },
        );
      }
    } catch (error) {
      console.log('LOGOUT REQUEST FAILED:', error);
    } finally {
      await clearLocalSession();
    }
  };

  // =====================================================
  // AUTH CONTEXT PROVIDER
  // =====================================================

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        mustChangePassword,
        loading,
        login,
        logout,
        completePasswordChange,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// =====================================================
// USE AUTH
// =====================================================

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
};
