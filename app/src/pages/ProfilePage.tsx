import React, {
  useEffect,
  useState,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import {
  Animated,
  Dimensions,
  View,
  Text,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Switch,
  Image,
  Linking,
  Platform,
  SafeAreaView,
  RefreshControl,
} from 'react-native';

import createStyles from '../style/profilePage';
import { useTheme } from '../context/ThemeContext';
import Ionicons from 'react-native-vector-icons/Ionicons';
import AttendanceHistory from '../components/AttendanceHistory';
import AttendanceReport from '../components/AttendanceReport';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/AuthContext';
import LeaveRequest from '../components/leaveRequest';
import Config from 'react-native-config';
import en from '../i18n/en';
import Clipboard from '@react-native-clipboard/clipboard';
import ReactNativeBlobUtil from 'react-native-blob-util';

interface Organisation {
  _id: string;
  name: string;
}

interface DocumentFile {
  _id: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  url: string;
}

interface Document {
  _id: string;
  employeeId: string;
  title: string;
  remark?: string | null;
  files: DocumentFile[];
  createdAt: string;
  updatedAt: string;
}

interface ProfilePageProps {
  route?: {
    params?: {
      openLeaveId?: string;
      notificationType?: string;
    };
  };
}

interface User {
  _id?: string;
  id?: string;
  userName: string;
  email: string;
  role: string;
  organisation?: string | Organisation | null;
  designation?: string;
}

const ProfilePage: React.FC<ProfilePageProps> = ({ route }) => {
  const { logout } = useAuth();
  const copy = en.profilePage;

  const [user, setUser] = useState<User | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);

  // Refresh states
  const [refreshing, setRefreshing] = useState(false);
  const [documentsRefreshing, setDocumentsRefreshing] = useState(false);

  // Document preview
  const [selectedDocument, setSelectedDocument] = useState<DocumentFile | null>(
    null,
  );

  const [documentPreviewVisible, setDocumentPreviewVisible] = useState(false);

  const [loading, setLoading] = useState(true);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Edit profile
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editUserName, setEditUserName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [updatingProfile, setUpdatingProfile] = useState(false);

  // Password
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);

  // Employee menu and modal
  const [employeeMenuVisible, setEmployeeMenuVisible] = useState(false);

  const [leaveRequestModalVisible, setLeaveRequestModalVisible] =
    useState(false);

  const openLeaveId =
    typeof route?.params?.openLeaveId === 'string'
      ? route.params.openLeaveId
      : undefined;

  const notificationType = String(
    route?.params?.notificationType || '',
  ).toUpperCase();

  const handledLeaveId = useRef<string | null>(null);

  const [employeeModal, setEmployeeModal] = useState<
    'documents' | 'attendance' | null
  >(null);

  const drawerSlide = useRef(new Animated.Value(1)).current;

  const drawerWidth = Math.min(Dimensions.get('window').width * 0.82, 360);

  const { theme, isDarkMode, toggleTheme } = useTheme();

  const styles = useMemo(() => createStyles(theme), [theme]);

  // Refresh indicator colors
  const refreshColors = useMemo(() => [theme.primary], [theme.primary]);

  useEffect(() => {
    if (employeeMenuVisible) {
      drawerSlide.setValue(1);

      Animated.timing(drawerSlide, {
        toValue: 0,
        duration: 240,
        useNativeDriver: true,
      }).start();
    }
  }, [employeeMenuVisible, drawerSlide]);

  // Open the employee leave-request drawer when an approval/rejection
  // notification is tapped.
  useEffect(() => {
    const isLeaveUpdate =
      notificationType === 'LEAVE_APPROVED' ||
      notificationType === 'LEAVE_REJECTED';

    if (
      !openLeaveId ||
      !isLeaveUpdate ||
      handledLeaveId.current === openLeaveId
    ) {
      return;
    }

    handledLeaveId.current = openLeaveId;
    setLeaveRequestModalVisible(true);
  }, [openLeaveId, notificationType]);

  const getOrganisationName = (
    organisation?: string | Organisation | null,
  ): string => {
    if (!organisation) {
      return copy.notAssigned;
    }

    if (typeof organisation === 'string') {
      return organisation;
    }

    return organisation.name || copy.notAssigned;
  };

  // Initial profile loading
  useEffect(() => {
    getUser();
  }, []);

  // GET EMPLOYEE DOCUMENTS
  const getDocuments = async (): Promise<void> => {
    try {
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        return;
      }

      const response = await axios.get(
        `${Config.API_URL}/api/documents/my-documents`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setDocuments(response.data.documents || []);
    } catch (error: any) {
      console.log('GET DOCUMENTS ERROR:', error?.response?.data || error);

      throw error;
    }
  };

  // GET USER
  const getUser = async (showError = true): Promise<void> => {
    try {
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        if (showError) {
          Alert.alert(copy.sessionExpiredTitle, copy.loginAgain);
        }
        return;
      }

      const response = await axios.get(`${Config.API_URL}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const loggedInUser = response.data.user;

      setUser(loggedInUser);
      setEditUserName(loggedInUser.userName || '');
      setEditEmail(loggedInUser.email || '');

      // Documents are issued to employees only.
      if (loggedInUser?.role?.toLowerCase() === 'employee') {
        await getDocuments();
      } else {
        setDocuments([]);
      }
    } catch (error: any) {
      console.log('GET USER ERROR:', error?.response?.data || error);

      if (showError) {
        Alert.alert(copy.errorTitle, copy.loadProfileError);
      }

      throw error;
    } finally {
      setLoading(false);
    }
  };

  // PULL TO REFRESH PROFILE
  const onRefresh = useCallback(async () => {
    if (refreshing) {
      return;
    }

    try {
      setRefreshing(true);

      // Reload profile and employee documents.
      await getUser(false);
    } catch (error: any) {
      console.log('PROFILE REFRESH ERROR:', error?.response?.data || error);

      Alert.alert(copy.errorTitle, copy.loadProfileError);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  // REFRESH DOCUMENTS
  const onRefreshDocuments = useCallback(async () => {
    if (documentsRefreshing) {
      return;
    }

    try {
      setDocumentsRefreshing(true);
      await getDocuments();
    } catch (error: any) {
      console.log('DOCUMENT REFRESH ERROR:', error?.response?.data || error);

      Alert.alert(copy.errorTitle, copy.loadProfileError);
    } finally {
      setDocumentsRefreshing(false);
    }
  }, [documentsRefreshing]);

  // OPEN EDIT PROFILE
  const openEditProfile = () => {
    if (!user) {
      return;
    }

    setEditUserName(user.userName || '');
    setEditEmail(user.email || '');
    setEditModalVisible(true);
  };

  // UPDATE PROFILE
  const updateProfile = async () => {
    if (!editUserName.trim()) {
      Alert.alert(copy.invalidUsernameTitle, copy.usernameRequired);
      return;
    }

    if (!editEmail.trim()) {
      Alert.alert(copy.invalidEmailTitle, copy.emailRequired);
      return;
    }

    try {
      setUpdatingProfile(true);

      const token = await AsyncStorage.getItem('token');

      if (!token) {
        Alert.alert(copy.sessionExpiredTitle, copy.loginAgain);
        return;
      }

      const response = await axios.patch(
        `${Config.API_URL}/api/auth/update-profile`,
        {
          userName: editUserName.trim(),
          email: editEmail.trim(),
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      console.log('UPDATE PROFILE RESPONSE:', response.data);

      setUser(prev =>
        prev
          ? {
              ...prev,
              userName: editUserName.trim(),
              email: editEmail.trim(),
            }
          : prev,
      );

      setEditModalVisible(false);

      Alert.alert(copy.profileUpdatedTitle, copy.profileUpdatedMessage);
    } catch (error: any) {
      console.log('UPDATE PROFILE ERROR:', error?.response?.data || error);

      Alert.alert(
        copy.updateFailedTitle,
        error?.response?.data?.message || copy.updateProfileError,
      );
    } finally {
      setUpdatingProfile(false);
    }
  };

  // UPDATE PASSWORD
  const updatePassword = async () => {
    if (
      !currentPassword.trim() ||
      !newPassword.trim() ||
      !confirmPassword.trim()
    ) {
      Alert.alert(copy.missingFieldsTitle, copy.passwordFieldsRequired);
      return;
    }

    if (newPassword.length < 8) {
      Alert.alert(copy.weakPasswordTitle, copy.passwordMinLength);
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert(copy.passwordMismatchTitle, copy.passwordMismatch);
      return;
    }

    try {
      setUpdatingPassword(true);

      const token = await AsyncStorage.getItem('token');

      if (!token) {
        Alert.alert(copy.sessionExpiredTitle, copy.loginAgain);
        return;
      }

      const response = await axios.patch(
        `${Config.API_URL}/api/auth/update-password`,
        {
          currentPassword,
          newPassword,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      console.log('UPDATE PASSWORD RESPONSE:', response.data);

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordModalVisible(false);

      // The server ends every session after a password change.
      Alert.alert(
        copy.passwordUpdatedTitle,
        copy.passwordUpdatedMessage,
        [{ text: copy.ok, onPress: () => logout() }],
        { cancelable: false },
      );
    } catch (error: any) {
      console.log('UPDATE PASSWORD ERROR:', error?.response?.data || error);

      Alert.alert(
        copy.passwordUpdateFailedTitle,
        error?.response?.data?.message || copy.updatePasswordError,
      );
    } finally {
      setUpdatingPassword(false);
    }
  };

  // OPEN DOCUMENT
  const openDocument = async (file: DocumentFile) => {
    if (!file.url) {
      Alert.alert(copy.errorTitle, copy.documentUrlUnavailable);
      return;
    }

    if (file.mimeType?.startsWith('image/')) {
      setSelectedDocument(file);
      setDocumentPreviewVisible(true);
      return;
    }

    try {
      await Linking.openURL(file.url);
    } catch (error) {
      console.log('OPEN DOCUMENT ERROR:', error);

      Alert.alert(copy.cannotOpenDocumentTitle, copy.cannotOpenDocumentMessage);
    }
  };

  // COPY DOCUMENT REMARK
  const copyDocumentRemark = (remark: string | null | undefined) => {
    const text = remark?.trim();

    if (!text) {
      Alert.alert('No Remark', 'There is no remark to copy.');
      return;
    }

    Clipboard.setString(text);
    Alert.alert('Copied', 'Remark copied to clipboard.');
  };

  // DOWNLOAD INDIVIDUAL DOCUMENT FILE
  const downloadDocument = async (file: DocumentFile) => {
    if (!file.url) {
      Alert.alert(copy.errorTitle, copy.documentUrlUnavailable);
      return;
    }

    try {
      const originalName = file.originalName || file.fileName || 'document';
      const safeFileName = originalName.replace(/[\\/:*?"<>|]/g, '_');
      const downloadDirectory =
        Platform.OS === 'android'
          ? ReactNativeBlobUtil.fs.dirs.DownloadDir
          : ReactNativeBlobUtil.fs.dirs.DocumentDir;
      const filePath = `${downloadDirectory}/${safeFileName}`;

      const config =
        Platform.OS === 'android'
          ? {
              addAndroidDownloads: {
                useDownloadManager: true,
                notification: true,
                title: safeFileName,
                description: 'Downloading document',
                mime: file.mimeType || 'application/octet-stream',
                mediaScannable: true,
                path: filePath,
              },
            }
          : {
              path: filePath,
              fileCache: true,
            };

      const response = await ReactNativeBlobUtil.config(config as any).fetch(
        'GET',
        file.url,
      );

      if (Platform.OS === 'android') {
        Alert.alert(
          'Download complete',
          'Your file has been saved to the Downloads folder.',
        );
      } else {
        const downloadedPath = response.path();

        if (downloadedPath) {
          await ReactNativeBlobUtil.ios.previewDocument(downloadedPath);
        } else {
          Alert.alert(
            'Download Error',
            'File downloaded, but its location could not be determined.',
          );
        }
      }
    } catch (error) {
      console.log('DOCUMENT DOWNLOAD ERROR:', error);
      Alert.alert(
        'Download failed',
        'Unable to download this document. Please try again.',
      );
    }
  };

  // LOGOUT
  const handleLogout = () => {
    setLogoutModalVisible(true);
  };

  const confirmLogout = async () => {
    try {
      setLoggingOut(true);
      await logout();
      setLogoutModalVisible(false);
    } catch (error) {
      console.log('LOGOUT ERROR:', error);
      Alert.alert(copy.errorTitle, copy.logoutError);
    } finally {
      setLoggingOut(false);
    }
  };

  const normalizedRole = String(user?.role || '')
    .trim()
    .toLowerCase();

  const isEmployee = normalizedRole === 'employee';
  const isAdmin = normalizedRole === 'admin';

  // LOADING
  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#202124" />
        <Text style={styles.loadingText}>{copy.loadingProfile}</Text>
      </View>
    );
  }

  // NO USER
  if (!user) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.errorText}>{copy.loadProfileError}</Text>

        <TouchableOpacity style={styles.retryButton} onPress={() => getUser()}>
          <Text style={styles.retryButtonText}>{copy.tryAgain}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <>
      <SafeAreaView style={[styles.container, { flex: 1 }]}>
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={refreshColors}
              tintColor={theme.primary}
              progressBackgroundColor={theme.background}
              enabled={!loading}
            />
          }
        >
          <View>
            {/* PROFILE HEADER */}
            <View style={styles.profileHeader}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {user.userName ? user.userName.charAt(0).toUpperCase() : 'U'}
                </Text>
              </View>

              <View style={styles.profileHeaderInfo}>
                <Text style={styles.profileName} numberOfLines={1}>
                  {user.userName}
                </Text>

                <Text style={styles.profileEmail} numberOfLines={1}>
                  {user.email}
                </Text>

                <View style={styles.roleBadge}>
                  <Text style={styles.roleText}>{user.role}</Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.settingItem}
                activeOpacity={0.7}
                onPress={openEditProfile}
              >
                <Ionicons
                  name="create-outline"
                  size={21}
                  color={theme.primary}
                />
              </TouchableOpacity>
            </View>

            {/* ACCOUNT INFORMATION */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>
                  {copy.accountInformation}
                </Text>
              </View>

              <View style={styles.infoCard}>
                {/* ORGANISATION */}
                <View style={styles.infoItem}>
                  <View style={styles.infoIcon}>
                    <Ionicons
                      name="business-outline"
                      size={19}
                      color={theme.primary}
                    />
                  </View>

                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>{copy.organisation}</Text>

                    <Text style={styles.infoValue} numberOfLines={2}>
                      {getOrganisationName(user.organisation)}
                    </Text>
                  </View>
                </View>

                <View style={styles.divider} />

                {isEmployee && (
                  <>
                    {/* ATTENDANCE */}
                    <TouchableOpacity
                      style={styles.infoItem}
                      activeOpacity={0.75}
                      onPress={() => setEmployeeModal('attendance')}
                    >
                      <View style={styles.infoIcon}>
                        <Ionicons
                          name="time-outline"
                          size={19}
                          color={theme.primary}
                        />
                      </View>

                      <View style={styles.infoContent}>
                        <Text style={styles.infoLabel}>{copy.attendance}</Text>
                        <Text style={styles.infoValue}>
                          {copy.viewAttendanceHistory}
                        </Text>
                      </View>

                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={theme.text}
                      />
                    </TouchableOpacity>

                    <View style={styles.divider} />

                    {/* DOCUMENTS */}
                    <TouchableOpacity
                      style={styles.infoItem}
                      activeOpacity={0.75}
                      onPress={() => {
                        setEmployeeModal('documents');
                        onRefreshDocuments();
                      }}
                    >
                      <View style={styles.infoIcon}>
                        <Ionicons
                          name="folder-open-outline"
                          size={19}
                          color={theme.primary}
                        />
                      </View>

                      <View style={styles.infoContent}>
                        <Text style={styles.infoLabel}>{copy.documents}</Text>
                        <Text style={styles.infoValue}>
                          {copy.documentCount(documents.length)}
                        </Text>
                      </View>

                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={theme.text}
                      />
                    </TouchableOpacity>

                    <View style={styles.divider} />
                  </>
                )}

                {/* ROLE */}
                <View style={styles.infoItem}>
                  <View style={styles.infoIcon}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={19}
                      color={theme.primary}
                    />
                  </View>

                  <View style={styles.infoContent}>
                    <Text style={styles.infoLabel}>{copy.accountRole}</Text>
                    <Text style={styles.infoValue}>{user.role}</Text>
                  </View>
                </View>

                <View style={styles.divider} />

                {/* DESIGNATION */}
                {isEmployee && (
                  <View style={styles.infoItem}>
                    <View style={styles.infoIcon}>
                      <Ionicons
                        name="briefcase-outline"
                        size={19}
                        color={theme.primary}
                      />
                    </View>

                    <View style={styles.infoContent}>
                      <Text style={styles.infoLabel}>{copy.designation}</Text>
                      <Text style={styles.infoValue}>
                        {user.designation || copy.notAssigned}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            </View>

            {/* ACCOUNT SETTINGS */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{copy.accountSettings}</Text>

              <View style={styles.settingsCard}>
                <View
                  style={[styles.settingRow, { backgroundColor: theme.white }]}
                >
                  <View>
                    <Text style={[styles.settingTitle, { color: theme.text }]}>
                      {copy.darkMode}
                    </Text>

                    <Text
                      style={[styles.settingSubtitle, { color: theme.text }]}
                    >
                      {isDarkMode ? copy.darkModeOn : copy.darkModeOff}
                    </Text>
                  </View>

                  <Switch value={isDarkMode} onValueChange={toggleTheme} />
                </View>

                <View style={styles.divider} />

                {/* EMPLOYEE LEAVE REQUEST */}
                {isEmployee && (
                  <TouchableOpacity
                    style={styles.settingItem}
                    activeOpacity={0.7}
                    onPress={() => setLeaveRequestModalVisible(true)}
                  >
                    <View style={styles.settingIcon}>
                      <Ionicons
                        name="calendar-outline"
                        size={22}
                        color={theme.primary}
                      />
                    </View>

                    <View style={styles.settingContent}>
                      <Text style={styles.settingTitle}>
                        {copy.leaveRequest}
                      </Text>
                      <Text style={styles.settingDescription}>
                        {copy.leaveRequestDescription}
                      </Text>
                    </View>

                    <Text style={styles.settingArrow}>›</Text>
                  </TouchableOpacity>
                )}

                {/* ATTENDANCE REPORTS (admin) */}
                {isAdmin && (
                  <>
                    <View style={styles.divider} />

                    <TouchableOpacity
                      style={styles.settingItem}
                      activeOpacity={0.7}
                      onPress={() => setEmployeeModal('attendance')}
                    >
                      <View style={styles.settingIcon}>
                        <Ionicons
                          name="stats-chart-outline"
                          size={22}
                          color={theme.primary}
                        />
                      </View>

                      <View style={styles.settingContent}>
                        <Text style={styles.settingTitle}>
                          {copy.attendanceReports}
                        </Text>
                        <Text style={styles.settingDescription}>
                          {copy.attendanceReportsDescription}
                        </Text>
                      </View>

                      <Text style={styles.settingArrow}>›</Text>
                    </TouchableOpacity>
                  </>
                )}

                <View style={styles.divider} />

                {/* CHANGE PASSWORD */}
                <TouchableOpacity
                  style={styles.settingItem}
                  activeOpacity={0.7}
                  onPress={() => setPasswordModalVisible(true)}
                >
                  <View style={styles.settingIcon}>
                    <Text style={styles.settingIconText}>•••</Text>
                  </View>

                  <View style={styles.settingContent}>
                    <Text style={styles.settingTitle}>
                      {copy.changePassword}
                    </Text>

                    <Text style={styles.settingDescription}>
                      {copy.changePasswordDescription}
                    </Text>
                  </View>

                  <Text style={styles.settingArrow}>›</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* LOGOUT */}
            <TouchableOpacity
              style={styles.logoutButton}
              activeOpacity={0.75}
              onPress={handleLogout}
            >
              <Text style={styles.logoutIcon}>↪</Text>
              <Text style={styles.logoutText}>{copy.logOut}</Text>
            </TouchableOpacity>

            <Text style={styles.footerText}>{copy.footer}</Text>
          </View>
        </ScrollView>
      </SafeAreaView>

      {/* LOGOUT CONFIRMATION MODAL */}
      <Modal
        visible={logoutModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          if (!loggingOut) {
            setLogoutModalVisible(false);
          }
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 18, 24, 0.58)',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 24,
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 380,
              backgroundColor: theme.background,
              borderRadius: 26,
              padding: 24,
              borderWidth: 1,
              borderColor: theme.text + '18',
              alignItems: 'center',
            }}
          >
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 22,
                backgroundColor: '#FCE8E6',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 18,
              }}
            >
              <Ionicons name="log-out-outline" size={30} color="#C7463B" />
            </View>

            <Text
              style={{
                color: theme.text,
                fontSize: 21,
                fontWeight: '800',
                textAlign: 'center',
                marginBottom: 8,
              }}
            >
              {copy.logoutTitle}
            </Text>

            <Text
              style={{
                color: theme.text,
                opacity: 0.68,
                fontSize: 14,
                lineHeight: 21,
                textAlign: 'center',
                marginBottom: 24,
              }}
            >
              {copy.logoutMessage}
            </Text>

            <TouchableOpacity
              onPress={confirmLogout}
              disabled={loggingOut}
              activeOpacity={0.85}
              style={{
                width: '100%',
                minHeight: 52,
                borderRadius: 16,
                backgroundColor: '#C7463B',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                marginBottom: 10,
                opacity: loggingOut ? 0.7 : 1,
              }}
            >
              {loggingOut ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="log-out-outline" size={19} color="#FFFFFF" />
                  <Text
                    style={{
                      color: '#FFFFFF',
                      fontSize: 15,
                      fontWeight: '700',
                      marginLeft: 9,
                    }}
                  >
                    {copy.confirmLogout}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setLogoutModalVisible(false)}
              disabled={loggingOut}
              activeOpacity={0.75}
              style={{
                width: '100%',
                minHeight: 48,
                borderRadius: 16,
                backgroundColor: theme.white,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: theme.text + '18',
              }}
            >
              <Text
                style={{
                  color: theme.text,
                  fontSize: 15,
                  fontWeight: '700',
                }}
              >
                {copy.cancel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* EDIT PROFILE MODAL */}
      <Modal
        visible={editModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={styles.modalContainer}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.modalHeader}>
                <View>
                  <Text style={styles.modalTitle}>{copy.editProfile}</Text>
                  <Text style={styles.modalSubtitle}>
                    {copy.editProfileSubtitle}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.modalCloseButton}
                  onPress={() => setEditModalVisible(false)}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              {/* USERNAME */}
              <View style={styles.modalInputContainer}>
                <Text style={styles.modalLabel}>{copy.username}</Text>

                <TextInput
                  style={styles.modalInput}
                  value={editUserName}
                  onChangeText={setEditUserName}
                  placeholder={copy.usernamePlaceholder}
                  placeholderTextColor="#9CA1A7"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              {/* EMAIL */}
              <View style={styles.modalInputContainer}>
                <Text style={styles.modalLabel}>{copy.emailAddress}</Text>

                <TextInput
                  style={styles.modalInput}
                  value={editEmail}
                  onChangeText={setEditEmail}
                  placeholder={copy.emailPlaceholder}
                  placeholderTextColor="#9CA1A7"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              <TouchableOpacity
                style={[
                  styles.modalPrimaryButton,
                  updatingProfile && styles.disabledButton,
                ]}
                disabled={updatingProfile}
                onPress={updateProfile}
              >
                {updatingProfile ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalPrimaryButtonText}>
                    {copy.saveChanges}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* CHANGE PASSWORD MODAL */}
      <Modal
        visible={passwordModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPasswordModalVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{copy.changePassword}</Text>
                <Text style={styles.modalSubtitle}>
                  {copy.changePasswordSubtitle}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={() => {
                  setPasswordModalVisible(false);
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmPassword('');
                }}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.modalInputContainer}>
              <Text style={styles.modalLabel}>{copy.currentPassword}</Text>

              <TextInput
                style={styles.modalInput}
                value={currentPassword}
                onChangeText={setCurrentPassword}
                placeholder={copy.currentPasswordPlaceholder}
                placeholderTextColor="#9CA1A7"
                secureTextEntry
              />
            </View>

            <View style={styles.modalInputContainer}>
              <Text style={styles.modalLabel}>{copy.newPassword}</Text>

              <TextInput
                style={styles.modalInput}
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder={copy.newPasswordPlaceholder}
                placeholderTextColor="#9CA1A7"
                secureTextEntry
              />
            </View>

            <View style={styles.modalInputContainer}>
              <Text style={styles.modalLabel}>{copy.confirmNewPassword}</Text>

              <TextInput
                style={styles.modalInput}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder={copy.confirmNewPasswordPlaceholder}
                placeholderTextColor="#9CA1A7"
                secureTextEntry
              />
            </View>

            <TouchableOpacity
              style={[
                styles.modalPrimaryButton,
                updatingPassword && styles.disabledButton,
              ]}
              disabled={updatingPassword}
              onPress={updatePassword}
            >
              {updatingPassword ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.modalPrimaryButtonText}>
                  {copy.updatePassword}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* EMPLOYEE LEAVE REQUEST MODAL */}
      <Modal
        visible={leaveRequestModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setLeaveRequestModalVisible(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              height: '85%',
              backgroundColor: theme.background,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingTop: 20,
              paddingHorizontal: 20,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 16,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.text,
                    fontSize: 20,
                    fontWeight: '700',
                  }}
                >
                  {copy.leaveRequest}
                </Text>

                <Text
                  style={{
                    color: theme.text,
                    opacity: 0.65,
                    fontSize: 13,
                    marginTop: 4,
                  }}
                >
                  {copy.leaveRequestModalSubtitle}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setLeaveRequestModalVisible(false)}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.white,
                  marginLeft: 12,
                }}
              >
                <Ionicons name="close" size={23} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View
              style={{
                height: 1,
                backgroundColor: theme.text,
                opacity: 0.12,
                marginBottom: 12,
              }}
            />

            <View style={{ flex: 1 }}>
              {(user?._id || user?.id) && (
                <LeaveRequest
                  employeeId={user._id || user.id}
                  initialLeaveId={openLeaveId}
                />
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* DOCUMENTS MODAL */}
      <Modal
        visible={employeeModal === 'documents'}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setEmployeeModal(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(10, 18, 35, 0.48)',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              height: '88%',
              backgroundColor: theme.background,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingTop: 20,
              paddingHorizontal: 18,
              paddingBottom: Platform.OS === 'ios' ? 24 : 14,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: theme.text + '12',
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 18,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: theme.text,
                    fontSize: 23,
                    fontWeight: '800',
                    letterSpacing: -0.4,
                  }}
                >
                  {copy.myDocuments}
                </Text>
                <View
                  style={{
                    alignSelf: 'flex-start',
                    marginTop: 7,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 20,
                    backgroundColor: theme.primary + '12',
                  }}
                >
                  <Text
                    style={{
                      color: theme.primary,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {copy.documentCount(documents.length)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setEmployeeModal(null)}
                activeOpacity={0.75}
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.white,
                  borderWidth: 1,
                  borderColor: theme.text + '15',
                }}
              >
                <Ionicons name="close" size={23} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View
              style={{
                height: 1,
                backgroundColor: theme.text,
                opacity: 0.1,
                marginBottom: 14,
              }}
            />

            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 28 }}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={documentsRefreshing}
                  onRefresh={onRefreshDocuments}
                  colors={refreshColors}
                  tintColor={theme.primary}
                  progressBackgroundColor={theme.background}
                />
              }
            >
              {documents.length === 0 ? (
                <View
                  style={{
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingVertical: 64,
                    paddingHorizontal: 24,
                    borderRadius: 20,
                    backgroundColor: theme.white,
                    borderWidth: 1,
                    borderColor: theme.text + '12',
                  }}
                >
                  <View
                    style={{
                      width: 66,
                      height: 66,
                      borderRadius: 22,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: theme.primary + '12',
                    }}
                  >
                    <Ionicons
                      name="folder-open-outline"
                      size={30}
                      color={theme.primary}
                    />
                  </View>
                  <Text
                    style={{
                      color: theme.text,
                      fontSize: 16,
                      fontWeight: '700',
                      marginTop: 16,
                    }}
                  >
                    {documentsRefreshing
                      ? copy.loadingProfile
                      : copy.noDocuments}
                  </Text>
                  {!documentsRefreshing && (
                    <TouchableOpacity
                      onPress={onRefreshDocuments}
                      activeOpacity={0.75}
                      style={{
                        marginTop: 14,
                        paddingHorizontal: 18,
                        paddingVertical: 10,
                        borderRadius: 12,
                        backgroundColor: theme.primary + '12',
                      }}
                    >
                      <Text style={{ color: theme.primary, fontWeight: '700' }}>
                        {copy.tryAgain}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                documents.map(document => (
                  <View
                    key={document._id}
                    style={{
                      marginBottom: 15,
                      padding: 15,
                      borderRadius: 20,
                      backgroundColor: theme.white,
                      borderWidth: 1,
                      borderColor: theme.text + '12',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        marginBottom: document.remark?.trim() ? 12 : 14,
                      }}
                    >
                      <View
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 13,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: theme.primary + '12',
                          marginRight: 11,
                        }}
                      >
                        <Ionicons
                          name="document-text-outline"
                          size={21}
                          color={theme.primary}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: theme.text,
                            fontSize: 16,
                            fontWeight: '800',
                          }}
                        >
                          {document.title}
                        </Text>
                        <Text
                          style={{
                            color: theme.text,
                            opacity: 0.55,
                            fontSize: 11,
                            marginTop: 3,
                          }}
                        >
                          {document.files.length}{' '}
                          {document.files.length === 1 ? 'file' : 'files'}
                        </Text>
                      </View>
                    </View>

                    {!!document.remark?.trim() && (
                      <View
                        style={{
                          marginBottom: 14,
                          padding: 13,
                          borderRadius: 14,
                          backgroundColor: theme.background,
                          borderWidth: 1,
                          borderColor: theme.text + '12',
                        }}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: 7,
                          }}
                        >
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                            }}
                          >
                            <Ionicons
                              name="chatbox-ellipses-outline"
                              size={15}
                              color={theme.primary}
                            />
                            <Text
                              style={{
                                color: theme.text,
                                fontSize: 12,
                                fontWeight: '800',
                                marginLeft: 6,
                              }}
                            >
                              Remark
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => copyDocumentRemark(document.remark)}
                            activeOpacity={0.75}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              paddingVertical: 5,
                              paddingHorizontal: 7,
                            }}
                          >
                            <Ionicons
                              name="copy-outline"
                              size={15}
                              color={theme.primary}
                            />
                            <Text
                              style={{
                                color: theme.primary,
                                fontSize: 12,
                                fontWeight: '700',
                                marginLeft: 5,
                              }}
                            >
                              Copy
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <Text
                          style={{
                            color: theme.text,
                            fontSize: 13,
                            lineHeight: 20,
                          }}
                        >
                          {document.remark.trim()}
                        </Text>
                      </View>
                    )}

                    {document.files.map(file => (
                      <View
                        key={file._id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          padding: 10,
                          marginTop: 7,
                          borderRadius: 15,
                          backgroundColor: theme.background,
                          borderWidth: 1,
                          borderColor: theme.text + '10',
                        }}
                      >
                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => openDocument(file)}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            flexDirection: 'row',
                            alignItems: 'center',
                          }}
                        >
                          {file.mimeType?.startsWith('image/') ? (
                            <Image
                              source={{ uri: file.url }}
                              style={{
                                width: 54,
                                height: 54,
                                borderRadius: 11,
                                backgroundColor: '#E5E7EB',
                              }}
                              resizeMode="cover"
                            />
                          ) : (
                            <View
                              style={{
                                width: 54,
                                height: 54,
                                borderRadius: 11,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: theme.primary + '12',
                              }}
                            >
                              <Ionicons
                                name={
                                  file.mimeType === 'application/pdf'
                                    ? 'document-text-outline'
                                    : 'document-outline'
                                }
                                size={25}
                                color={theme.primary}
                              />
                            </View>
                          )}
                          <View
                            style={{ flex: 1, minWidth: 0, marginLeft: 11 }}
                          >
                            <Text
                              numberOfLines={2}
                              style={{
                                color: theme.text,
                                fontSize: 12,
                                fontWeight: '700',
                                lineHeight: 17,
                              }}
                            >
                              {file.originalName || file.fileName}
                            </Text>
                            <Text
                              style={{
                                color: theme.text,
                                opacity: 0.55,
                                fontSize: 11,
                                marginTop: 4,
                              }}
                            >
                              Tap to preview
                            </Text>
                          </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => downloadDocument(file)}
                          style={{
                            minHeight: 38,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            paddingHorizontal: 11,
                            marginLeft: 8,
                            borderRadius: 11,
                            backgroundColor: theme.primary,
                          }}
                        >
                          <Ionicons
                            name="download-outline"
                            size={16}
                            color="#FFFFFF"
                          />
                          <Text
                            style={{
                              color: '#FFFFFF',
                              fontSize: 11,
                              fontWeight: '800',
                              marginLeft: 5,
                            }}
                          >
                            Download
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* IMAGE PREVIEW MODAL */}
      <Modal
        visible={documentPreviewVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setDocumentPreviewVisible(false);
          setSelectedDocument(null);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.9)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 20,
          }}
        >
          <TouchableOpacity
            onPress={() => {
              setDocumentPreviewVisible(false);
              setSelectedDocument(null);
            }}
            accessibilityLabel={copy.closeDocumentPreview}
            style={{
              position: 'absolute',
              top: Platform.OS === 'ios' ? 55 : 25,
              right: 20,
              zIndex: 2,
              padding: 10,
            }}
          >
            <Ionicons name="close" size={30} color="#FFFFFF" />
          </TouchableOpacity>

          {selectedDocument && (
            <>
              <Text
                numberOfLines={2}
                style={{
                  color: '#FFFFFF',
                  fontSize: 15,
                  fontWeight: '600',
                  textAlign: 'center',
                  marginBottom: 18,
                }}
              >
                {selectedDocument.originalName || selectedDocument.fileName}
              </Text>

              <Image
                source={{ uri: selectedDocument.url }}
                style={{
                  width: '100%',
                  height: '78%',
                }}
                resizeMode="contain"
              />
            </>
          )}
        </View>
      </Modal>

      {/* ATTENDANCE MODAL */}
      <Modal
        visible={employeeModal === 'attendance'}
        transparent
        animationType="slide"
        onRequestClose={() => setEmployeeModal(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              height: '85%',
              backgroundColor: theme.background,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingTop: 20,
              paddingHorizontal: 20,
              overflow: 'hidden',
            }}
          >
            {/* HEADER */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 16,
              }}
            >
              <View>
                <Text
                  style={{
                    color: theme.text,
                    fontSize: 20,
                    fontWeight: '700',
                  }}
                >
                  {isAdmin ? copy.attendanceReports : copy.attendanceHistory}
                </Text>

                <Text
                  style={{
                    color: theme.text,
                    opacity: 0.65,
                    fontSize: 13,
                    marginTop: 4,
                  }}
                >
                  {isAdmin
                    ? copy.allEmployeesByPeriod
                    : copy.viewAttendanceRecords}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setEmployeeModal(null)}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.white,
                }}
              >
                <Ionicons name="close" size={23} color={theme.text} />
              </TouchableOpacity>
            </View>

            <View
              style={{
                height: 1,
                backgroundColor: theme.text,
                opacity: 0.12,
                marginBottom: 12,
              }}
            />

            {/* ATTENDANCE COMPONENT */}
            <View style={{ flex: 1 }}>
              {isAdmin ? <AttendanceReport /> : <AttendanceHistory />}
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

export default ProfilePage;
