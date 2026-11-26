import React, { useEffect } from 'react';

import { ActivityIndicator, View } from 'react-native';

import { NavigationContainer } from '@react-navigation/native';

import { createNativeStackNavigator } from '@react-navigation/native-stack';

import BottomNavigation from './BottomNavigation';
import LoginPage from '../pages/LoginPage';
import ChangeInitialPassword from '../pages/ChangeInitialPassword';
import Notification from '../components/notification';
import CompanyCalendar from '../components/CompanyCalander';

import { useAuth } from '../context/AuthContext';

import {
  notificationNavigationRef,
  setNotificationNavigationEnabled,
} from './notificationNavigation';

// =====================================================
// NAVIGATION TYPES
// =====================================================

type RootStackParamList = {
  Login: undefined;
  Register: undefined;
  Main: undefined;
  ChangeInitialPassword: undefined;
  Notification: undefined;
  CompanyCalendar: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

// =====================================================
// NAVIGATION
// =====================================================

const Navigation = () => {
  const { isAuthenticated, mustChangePassword, loading } = useAuth();

  // =====================================================
  // NOTIFICATION NAVIGATION CONTROL
  //
  // Disable notification navigation when:
  // 1. User is logged out.
  // 2. User must change their password.
  //
  // Enable it only after normal authentication.
  // =====================================================

  useEffect(() => {
    void setNotificationNavigationEnabled(
      isAuthenticated && !mustChangePassword,
    );
  }, [isAuthenticated, mustChangePassword]);

  // =====================================================
  // LOADING SCREEN
  // =====================================================

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <ActivityIndicator size="large" />
      </View>
    );
  }

  // =====================================================
  // NAVIGATION CONTAINER
  // =====================================================

  return (
    <NavigationContainer
      ref={notificationNavigationRef}
      onReady={() => {
        console.log('NAVIGATION CONTAINER READY');

        // Enable notification navigation only when the user
        // is authenticated and has completed password change.
        void setNotificationNavigationEnabled(
          isAuthenticated && !mustChangePassword,
        );
      }}
    >
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
        }}
      >
        {/* =============================================
            LOGGED OUT
        ============================================= */}

        {!isAuthenticated ? (
          <Stack.Screen name="Login" component={LoginPage} />
        ) : mustChangePassword ? (
          /* =============================================
             MANDATORY PASSWORD CHANGE

             Only this screen is accessible until the
             user successfully changes their password.
          ============================================= */

          <Stack.Screen
            name="ChangeInitialPassword"
            component={ChangeInitialPassword}
            options={{
              gestureEnabled: false,
            }}
          />
        ) : (
          /* =============================================
             NORMAL AUTHENTICATED APPLICATION
          ============================================= */

          <>
            <Stack.Screen name="Main" component={BottomNavigation} />

            <Stack.Screen name="Notification" component={Notification} />

            <Stack.Screen name="CompanyCalendar" component={CompanyCalendar} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default Navigation;
