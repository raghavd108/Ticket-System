import React, { useState } from 'react';

import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Keyboard,
} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import Config from 'react-native-config';
import Ionicons from 'react-native-vector-icons/Ionicons';

import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const API_URL = Config.API_URL;

// =====================================================
// CHANGE INITIAL PASSWORD
// =====================================================

const ChangeInitialPassword: React.FC = () => {
  const { completePasswordChange, logout } = useAuth();

  const { theme } = useTheme();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  // =====================================================
  // PASSWORD VALIDATION
  // =====================================================

  const validatePassword = () => {
    if (!newPassword.trim() || !confirmPassword.trim()) {
      setMessage('Please fill in both password fields.');
      return false;
    }

    if (newPassword.length < 8) {
      setMessage('Password must contain at least 8 characters.');
      return false;
    }

    if (newPassword !== confirmPassword) {
      setMessage('New password and confirm password do not match.');
      return false;
    }

    return true;
  };

  // =====================================================
  // CHANGE PASSWORD API
  // =====================================================

  const handleSubmit = async () => {
    if (loading) return;

    Keyboard.dismiss();
    setMessage('');

    if (!validatePassword()) {
      return;
    }

    try {
      setLoading(true);

      const token = await AsyncStorage.getItem('token');

      if (!token) {
        setMessage('Your session has expired. Please log in again.');
        await logout();
        return;
      }

      const response = await axios.patch(
        `${API_URL}/api/auth/complete-initial-password`,
        {
          newPassword,
          confirmPassword,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          timeout: 15000,
        },
      );

      // =================================================
      // GET REPLACEMENT JWT
      // =================================================

      const newToken = response.data?.token || response.data?.data?.token;

      if (!newToken || typeof newToken !== 'string') {
        throw new Error(
          'Password was changed, but the server did not return a new authentication token. Please contact your administrator.',
        );
      }

      // =================================================
      // KEEP USER AUTHENTICATED
      //
      // Verify and save the replacement token.
      // Set mustChangePassword to false.
      // Navigation will automatically open Home.
      // =================================================

      await completePasswordChange(newToken);
    } catch (error: any) {
      console.log(
        'INITIAL PASSWORD CHANGE ERROR:',
        error?.response?.data || error,
      );

      setMessage(
        error?.response?.data?.message ||
          error?.message ||
          'Unable to change your password. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // INPUT STYLES
  // =====================================================

  const inputStyle = [
    styles.input,
    {
      backgroundColor: theme.input,
      color: theme.text,
      borderColor: theme.border,
    },
  ];

  // =====================================================
  // RENDER
  // =====================================================

  return (
    <SafeAreaView
      style={[
        styles.container,
        {
          backgroundColor: theme.background,
        },
      ]}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={
            Platform.OS === 'ios' ? 'interactive' : 'on-drag'
          }
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.white,
                borderColor: theme.border,
              },
            ]}
          >
            {/* =====================================
                HEADER ICON
            ===================================== */}

            <View
              style={[
                styles.iconWrapper,
                {
                  backgroundColor: theme.primarySoft,
                },
              ]}
            >
              <Ionicons
                name="shield-checkmark-outline"
                size={36}
                color={theme.primary}
              />
            </View>

            {/* =====================================
                HEADER
            ===================================== */}

            <Text
              style={[
                styles.title,
                {
                  color: theme.text,
                },
              ]}
            >
              Change Your Password
            </Text>

            <Text
              style={[
                styles.subtitle,
                {
                  color: theme.muted,
                },
              ]}
            >
              For your account security, you must create a new password before
              continuing to the application.
            </Text>

            {/* =====================================
                NEW PASSWORD
            ===================================== */}

            <Text
              style={[
                styles.label,
                {
                  color: theme.text,
                },
              ]}
            >
              New Password
            </Text>

            <View style={styles.passwordContainer}>
              <TextInput
                style={[inputStyle, styles.passwordInput]}
                value={newPassword}
                onChangeText={value => {
                  setNewPassword(value);
                  setMessage('');
                }}
                placeholder="Enter new password"
                placeholderTextColor={theme.muted}
                secureTextEntry={!showNewPassword}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                returnKeyType="next"
                accessibilityLabel="New password"
              />

              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowNewPassword(previous => !previous)}
                disabled={loading}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  showNewPassword ? 'Hide password' : 'Show password'
                }
              >
                <Ionicons
                  name={showNewPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={21}
                  color={theme.muted}
                />
              </TouchableOpacity>
            </View>

            {/* =====================================
                CONFIRM PASSWORD
            ===================================== */}

            <Text
              style={[
                styles.label,
                {
                  color: theme.text,
                },
              ]}
            >
              Confirm New Password
            </Text>

            <View style={styles.passwordContainer}>
              <TextInput
                style={[inputStyle, styles.passwordInput]}
                value={confirmPassword}
                onChangeText={value => {
                  setConfirmPassword(value);
                  setMessage('');
                }}
                placeholder="Confirm new password"
                placeholderTextColor={theme.muted}
                secureTextEntry={!showConfirmPassword}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                returnKeyType="done"
                onSubmitEditing={handleSubmit}
                accessibilityLabel="Confirm new password"
              />

              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowConfirmPassword(previous => !previous)}
                disabled={loading}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  showConfirmPassword
                    ? 'Hide confirm password'
                    : 'Show confirm password'
                }
              >
                <Ionicons
                  name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={21}
                  color={theme.muted}
                />
              </TouchableOpacity>
            </View>

            {/* =====================================
                PASSWORD REQUIREMENT
            ===================================== */}

            <View style={styles.requirementContainer}>
              <Ionicons
                name="information-circle-outline"
                size={15}
                color={theme.muted}
              />

              <Text
                style={[
                  styles.requirementText,
                  {
                    color: theme.muted,
                  },
                ]}
              >
                Your password must contain at least 8 characters.
              </Text>
            </View>

            {/* =====================================
                ERROR MESSAGE
            ===================================== */}

            {message ? (
              <View
                style={[
                  styles.messageContainer,
                  {
                    backgroundColor: theme.dangerSoft,
                  },
                ]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={17}
                  color={theme.danger}
                />

                <Text
                  style={[
                    styles.messageText,
                    {
                      color: theme.danger,
                    },
                  ]}
                >
                  {message}
                </Text>
              </View>
            ) : null}

            {/* =====================================
                SUBMIT BUTTON
            ===================================== */}

            <TouchableOpacity
              style={[
                styles.submitButton,
                {
                  backgroundColor: theme.primary,
                  opacity: loading ? 0.7 : 1,
                },
              ]}
              onPress={handleSubmit}
              disabled={loading}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Change password"
            >
              {loading ? (
                <ActivityIndicator color={theme.everWhite} />
              ) : (
                <>
                  <Text
                    style={[
                      styles.submitButtonText,
                      {
                        color: theme.everWhite,
                      },
                    ]}
                  >
                    Change Password
                  </Text>

                  <Ionicons
                    name="arrow-forward"
                    size={19}
                    color={theme.everWhite}
                  />
                </>
              )}
            </TouchableOpacity>

            {/* =====================================
                SECURITY FOOTER
            ===================================== */}

            <View
              style={[
                styles.footer,
                {
                  borderTopColor: theme.divider,
                },
              ]}
            >
              <Ionicons
                name="lock-closed-outline"
                size={14}
                color={theme.muted}
              />

              <Text
                style={[
                  styles.footerText,
                  {
                    color: theme.muted,
                  },
                ]}
              >
                Your account is protected by secure authentication.
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

// =====================================================
// STYLES
// =====================================================

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },

  container: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 25,
  },

  card: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 18,
    padding: 22,
  },

  iconWrapper: {
    width: 70,
    height: 70,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },

  title: {
    fontSize: 23,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.4,
  },

  subtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 26,
  },

  label: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 9,
    marginTop: 15,
  },

  passwordContainer: {
    position: 'relative',
    justifyContent: 'center',
  },

  input: {
    height: 52,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '500',
  },

  passwordInput: {
    paddingRight: 50,
  },

  eyeButton: {
    position: 'absolute',
    right: 14,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },

  requirementContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 6,
  },

  requirementText: {
    fontSize: 11,
    lineHeight: 16,
  },

  messageContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    marginTop: 18,
    gap: 8,
  },

  messageText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 18,
  },

  submitButton: {
    minHeight: 52,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 25,
  },

  submitButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    marginTop: 23,
    paddingTop: 17,
    gap: 7,
  },

  footerText: {
    fontSize: 10,
    textAlign: 'center',
  },
});

export default ChangeInitialPassword;
