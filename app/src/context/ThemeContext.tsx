import React, { createContext, useContext, useState, ReactNode } from 'react';

interface Theme {
  background: string;
  white: string;
  ink: string;
  text: string;
  muted: string;
  light: string;

  primary: string;
  primaryDark: string;
  primarySoft: string;
  softPrimary: string;
  accent: string;

  blue: string;
  blueSoft: string;

  coral: string;
  coralSoft: string;

  orange: string;
  orangeSoft: string;

  green: string;
  greenSoft: string;

  success: string;
  successSoft: string;

  danger: string;
  dangerSoft: string;

  warning: string;
  warningSoft: string;

  input: string;

  border: string;
  divider: string;
  dark: string;
  everWhite: string;
}

interface ThemeContextType {
  isDarkMode: boolean;
  theme: Theme;
  toggleTheme: () => void;
}

// ==========================================
// LIGHT THEME
// ==========================================

const lightTheme: Theme = {
  // Main background
  background: '#F4F7FC',

  // Cards and surfaces
  white: '#FFFFFF',
  everWhite: '#FFFFFF',

  // Text
  ink: '#14213D',
  text: '#14213D',
  muted: '#5B6B85',
  light: '#8593A8',

  // Brand - SPIC Navy Blue
  primary: '#0B3B8C',
  primaryDark: '#072A66',
  primarySoft: '#E6EEFA',
  softPrimary: '#E6EEFA',

  // Brand accent - SPIC Orange
  accent: '#F7931E',

  // Supporting colours
  blue: '#1B65C7',
  blueSoft: '#E7F0FC',

  // Coral
  coral: '#C0392B',
  coralSoft: '#FCEAE8',

  // Orange text-safe colours
  orange: '#B45309',
  orangeSoft: '#FEF1E2',

  // Success green
  green: '#1E7B4C',
  greenSoft: '#E5F4EC',

  // Status colours
  success: '#1E7B4C',
  successSoft: '#E5F4EC',

  danger: '#C0392B',
  dangerSoft: '#FCEAE8',

  warning: '#8A5A00',
  warningSoft: '#FFF6D6',

  // Inputs
  input: '#FFFFFF',

  // Borders and dividers
  border: '#DCE3EE',
  divider: '#E9EEF5',

  // Dark surface
  dark: '#0A1630',
};

// ==========================================
// DARK THEME
// ==========================================

const darkTheme: Theme = {
  // Main background
  background: '#0A1220',

  // Cards and surfaces
  white: '#131D30',
  everWhite: '#FFFFFF',

  // Text
  ink: '#EEF2F8',
  text: '#EEF2F8',
  muted: '#9AA8BF',
  light: '#7A8AA3',

  // Brand - Lighter SPIC Blue for dark mode
  primary: '#3B7BE8',
  primaryDark: '#9CC3FF',
  primarySoft: '#18305A',
  softPrimary: '#18305A',

  // Brand accent - SPIC Orange
  accent: '#F7931E',

  // Supporting colours
  blue: '#5BB4F0',
  blueSoft: '#102E44',

  // Coral
  coral: '#FF7A6E',
  coralSoft: '#3A1F24',

  // Orange text-safe colours
  orange: '#FFA94D',
  orangeSoft: '#3A2A17',

  // Success green
  green: '#5CC98F',
  greenSoft: '#143326',

  // Status colours
  success: '#5CC98F',
  successSoft: '#143326',

  danger: '#FF7A6E',
  dangerSoft: '#3A1F24',

  warning: '#F5C451',
  warningSoft: '#3A3016',

  // Inputs
  input: '#0F1A2B',

  // Borders and dividers
  border: '#26344D',
  divider: '#1C283D',

  // Dark surface
  dark: '#050A14',
};

// ==========================================
// THEME CONTEXT
// ==========================================

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

// ==========================================
// THEME PROVIDER
// ==========================================

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [isDarkMode, setIsDarkMode] = useState(false);

  const toggleTheme = () => {
    setIsDarkMode(prev => !prev);
  };

  const theme = isDarkMode ? darkTheme : lightTheme;

  return (
    <ThemeContext.Provider
      value={{
        isDarkMode,
        theme,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

// ==========================================
// CUSTOM THEME HOOK
// ==========================================

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }

  return context;
};
