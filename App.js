import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Dimensions,
  Alert,
  TextInput,
  Modal,
  StatusBar,
  PanResponder,
  Vibration
} from 'react-native';
import { Camera, CameraView } from 'expo-camera';
import io from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

// Public fallback for hosted server (used when QR provides a private IP)
const PUBLIC_SERVER_URL =
  (Constants?.expoConfig?.extra && Constants.expoConfig.extra.PUBLIC_SERVER_URL) ||
  'http:localhost:3000';

export default function App() {
  // State management
  const [hasPermission, setHasPermission] = useState(null);
  const [scanned, setScanned] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [connectionData, setConnectionData] = useState(null);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [keyboardText, setKeyboardText] = useState('');
  const [trackpadSensitivity, setTrackpadSensitivity] = useState(4);

  // Refs
  const socketRef = useRef(null);
  const lastTouchRef = useRef({ x: 0, y: 0, time: 0 });
  const lastMoveTime = useRef(0);

  useEffect(() => {
    getCameraPermissions();
    loadConnectionData();
    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, []);

  // Camera permissions
  const getCameraPermissions = async () => {
    const { status } = await Camera.requestCameraPermissionsAsync();
    setHasPermission(status === 'granted');
  };

  // Load saved connection data
  const loadConnectionData = async () => {
    try {
      const savedData = await AsyncStorage.getItem('connectionData');
      if (savedData) {
        const data = JSON.parse(savedData);
        setConnectionData(data);
      }
    } catch (error) {
      console.error('Error loading connection data:', error);
    }
  };

  // Determine server URL from connection data (supports hosted HTTPS or local LAN HTTP)
  const isLocalIp = (host) => {
    return /^((10\.)|(192\.168\.)|(172\.(1[6-9]|2[0-9]|3[0-1])\.))/.test(host);
  };

  const resolveServerUrl = (data) => {
    if (!data) return null;
    // Prefer explicit fields if present
    if (data.serverUrl) return data.serverUrl;
    if (data.url) return data.url;
    if (data.host) {
      const scheme = data.secure === false ? 'http' : 'https';
      return `${scheme}://${data.host}${data.path || ''}`;
    }
    if (data.ip) {
      const host = String(data.ip).replace(/\/$/, '');
      // If QR encodes a full URL in ip, use it directly
      if (/^https?:\/\//i.test(host)) return host;
      // If the IP is private (LAN), using it from the internet will fail.
      // In that case, fall back to the public hosted server URL.
      if (isLocalIp(host)) {
        return PUBLIC_SERVER_URL;
      }
      // If it's a public IP or hostname, choose scheme by presence of port
      if (data.port) {
        // If port 80 -> http, 443 -> https, else assume http unless secure flag given
        if (String(data.port) === '443' || data.secure === true) return `https://${host}`;
        if (String(data.port) === '80') return `http://${host}`;
        return `http://${host}:${data.port}`;
      }
      // No port provided; prefer https for public endpoints
      return `https://${host}`;
    }
    return null;
  };

  // Save connection data
  const saveConnectionData = async (data) => {
    try {
      await AsyncStorage.setItem('connectionData', JSON.stringify(data));
    } catch (error) {
      console.error('Error saving connection data:', error);
    }
  };

  // QR Code scanner handler
  const handleBarCodeScanned = ({ data }) => {
    setScanned(true);
    try {
      const connectionInfo = JSON.parse(data);
      
      if (connectionInfo.ip && connectionInfo.port && connectionInfo.roomId) {
        setConnectionData(connectionInfo);
        saveConnectionData(connectionInfo);
        setShowScanner(false);
        connectToServer(connectionInfo);
      } else {
        Alert.alert('Invalid QR Code', 'This QR code does not contain valid connection information.');
      }
    } catch (error) {
      Alert.alert('Invalid QR Code', 'Unable to parse QR code data.');
    }
  };

  // Connect to server
  const connectToServer = (connData = connectionData) => {
    if (!connData) {
      Alert.alert('No Connection Data', 'Please scan a QR code first.');
      return;
    }

    try {
      const serverUrl = resolveServerUrl(connData);
      if (!serverUrl) {
        Alert.alert('Invalid Connection', 'Missing or invalid server URL.');
        return;
      }

      const newSocket = io(serverUrl, {
        transports: ['websocket'],
        path: connData.socketPath || '/socket.io',
        timeout: 10000,
      });

      newSocket.on('connect', () => {
        console.log('Connected to server');
        setConnected(true);
        setSocket(newSocket);
        socketRef.current = newSocket;
        
        // Join room
        newSocket.emit('join-room', connData.roomId);
      });

      newSocket.on('room-joined', (response) => {
        if (response.success) {
          Alert.alert('Connected!', `Connected to room: ${response.roomId}`);
          Vibration.vibrate(100);
        } else {
          Alert.alert('Connection Failed', response.error || 'Failed to join room');
          setConnected(false);
        }
      });

      newSocket.on('disconnect', () => {
        console.log('Disconnected from server');
        setConnected(false);
        setSocket(null);
        socketRef.current = null;
      });

      newSocket.on('connect_error', (error) => {
        console.error('Connection error:', error);
        Alert.alert('Connection Error', 'Unable to connect to the server. Make sure you are on the same network.');
        setConnected(false);
      });

    } catch (error) {
      Alert.alert('Connection Error', 'Failed to establish connection.');
    }
  };

  // Disconnect from server
  const disconnect = () => {
    if (socketRef.current) {
      socketRef.current.disconnect();
    }
    setConnected(false);
    setSocket(null);
    socketRef.current = null;
  };

  // Send mouse movement with throttling
  const sendMouseMove = (deltaX, deltaY) => {
    if (socketRef.current && connected) {
      const now = Date.now();
      // Throttle to maximum 60 FPS (16.67ms between events)
      if (now - lastMoveTime.current > 16) {
        socketRef.current.emit('mouse-move', {
          deltaX: Math.round(deltaX * trackpadSensitivity),
          deltaY: Math.round(deltaY * trackpadSensitivity)
        });
        lastMoveTime.current = now;
      }
    }
  };

  // Send mouse click
  const sendMouseClick = (button = 'left') => {
    if (socketRef.current && connected) {
      socketRef.current.emit('mouse-click', { button });
      Vibration.vibrate(50);
    }
  };

  // Send scroll
  const sendScroll = (deltaX, deltaY) => {
    if (socketRef.current && connected) {
      socketRef.current.emit('scroll', { deltaX, deltaY });
    }
  };

  // Send key press
  const sendKeyPress = (key, text = null) => {
    if (socketRef.current && connected) {
      socketRef.current.emit('key-press', { key, text });
      Vibration.vibrate(30);
    }
  };

  // Trackpad gesture handler
  const trackpadResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    
    onPanResponderGrant: (evt) => {
      const now = Date.now();
      const touch = evt.nativeEvent;
      
      // Detect double tap for left click
      if (now - lastTouchRef.current.time < 300 && 
          Math.abs(touch.pageX - lastTouchRef.current.x) < 30 &&
          Math.abs(touch.pageY - lastTouchRef.current.y) < 30) {
        sendMouseClick('left');
      }
      
      lastTouchRef.current = {
        x: touch.pageX,
        y: touch.pageY,
        time: now
      };
    },
    
    onPanResponderMove: (evt, gestureState) => {
      const deltaX = gestureState.dx / 3; // Increased sensitivity from /10 to /3
      const deltaY = gestureState.dy / 3; // Increased sensitivity from /10 to /3
      sendMouseMove(deltaX, deltaY);
    }
  });

  // Send keyboard text
  const sendKeyboardText = () => {
    if (keyboardText.trim()) {
      sendKeyPress(null, keyboardText);
      setKeyboardText('');
      setShowKeyboard(false);
    }
  };

  if (hasPermission === null) {
    return (
      <View style={styles.container}>
        <Text>Requesting camera permission...</Text>
      </View>
    );
  }

  if (hasPermission === false) {
    return (
      <View style={styles.container}>
        <Text style={styles.errorText}>No access to camera</Text>
        <TouchableOpacity style={styles.button} onPress={getCameraPermissions}>
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" backgroundColor="#667eea" />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Remote Mouse</Text>
        <View style={styles.connectionStatus}>
          <View style={[styles.statusDot, { backgroundColor: connected ? '#4CAF50' : '#FF9800' }]} />
          <Text style={styles.statusText}>{connected ? 'Connected' : 'Disconnected'}</Text>
        </View>
      </View>

      {!connected ? (
        // Connection Screen
        <View style={styles.connectionScreen}>
          <Text style={styles.instructionText}>
            {connectionData ? 'Tap Connect to reconnect' : 'Scan QR code from your computer'}
          </Text>
          
          {connectionData && (
            <View style={styles.connectionInfo}>
              <Text style={styles.connectionInfoText}>Server: {connectionData.ip}:{connectionData.port}</Text>
              <Text style={styles.connectionInfoText}>Room: {connectionData.roomId}</Text>
            </View>
          )}
          
          <TouchableOpacity 
            style={styles.scanButton} 
            onPress={() => {
              setScanned(false);
              setShowScanner(true);
            }}
          >
            <Text style={styles.scanButtonText}>📷 Scan QR Code</Text>
          </TouchableOpacity>
          
          {connectionData && (
            <TouchableOpacity style={styles.connectButton} onPress={() => connectToServer()}>
              <Text style={styles.connectButtonText}>🔗 Connect</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        // Control Screen
        <View style={styles.controlScreen}>
          {/* Trackpad */}
          <View style={styles.trackpadContainer}>
            <Text style={styles.trackpadLabel}>Trackpad</Text>
            <View 
              style={styles.trackpad}
              {...trackpadResponder.panHandlers}
            >
              <Text style={styles.trackpadHint}>Move • Double tap to click</Text>
            </View>
          </View>
          
          {/* Control Buttons */}
          <View style={styles.controlButtons}>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.controlButton} onPress={() => sendMouseClick('left')}>
                <Text style={styles.controlButtonText}>Left Click</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButton} onPress={() => sendMouseClick('right')}>
                <Text style={styles.controlButtonText}>Right Click</Text>
              </TouchableOpacity>
            </View>
            
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.controlButton} onPress={() => setShowKeyboard(true)}>
                <Text style={styles.controlButtonText}>⌨️ Keyboard</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButton} onPress={disconnect}>
                <Text style={styles.controlButtonText}>❌ Disconnect</Text>
              </TouchableOpacity>
            </View>
            
            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.controlButton} onPress={() => sendKeyPress('escape')}>
                <Text style={styles.controlButtonText}>ESC</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButton} onPress={() => sendKeyPress('enter')}>
                <Text style={styles.controlButtonText}>⏎ Enter</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.controlButton} onPress={() => sendKeyPress('tab')}>
                <Text style={styles.controlButtonText}>Tab</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* QR Scanner Modal */}
      <Modal visible={showScanner} animationType="slide">
        <View style={styles.scannerContainer}>
          <CameraView
            onBarcodeScanned={scanned ? undefined : handleBarCodeScanned}
            style={StyleSheet.absoluteFillObject}
          />
          
          <View style={styles.scannerOverlay}>
            <Text style={styles.scannerText}>Scan the QR code on your computer</Text>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => setShowScanner(false)}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Keyboard Modal */}
      <Modal visible={showKeyboard} transparent animationType="slide">
        <View style={styles.keyboardModal}>
          <View style={styles.keyboardContainer}>
            <Text style={styles.keyboardTitle}>Type Text</Text>
            <TextInput
              style={styles.keyboardInput}
              value={keyboardText}
              onChangeText={setKeyboardText}
              placeholder="Enter text to send..."
              multiline
              autoFocus
            />
            <View style={styles.keyboardButtons}>
              <TouchableOpacity style={styles.keyboardButton} onPress={() => setShowKeyboard(false)}>
                <Text style={styles.keyboardButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.keyboardSendButton} onPress={sendKeyboardText}>
                <Text style={styles.keyboardSendButtonText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#667eea',
    paddingTop: 50,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    color: 'white',
    fontSize: 24,
    fontWeight: 'bold',
  },
  connectionStatus: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginRight: 8,
  },
  statusText: {
    color: 'white',
    fontSize: 14,
  },
  connectionScreen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  instructionText: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 30,
    color: '#333',
  },
  connectionInfo: {
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  connectionInfoText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
    fontFamily: 'monospace',
  },
  scanButton: {
    backgroundColor: '#667eea',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 25,
    marginBottom: 15,
  },
  scanButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  connectButton: {
    backgroundColor: '#4CAF50',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 25,
  },
  connectButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  controlScreen: {
    flex: 1,
    padding: 20,
  },
  trackpadContainer: {
    flex: 1,
    marginBottom: 20,
  },
  trackpadLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
    textAlign: 'center',
  },
  trackpad: {
    flex: 1,
    backgroundColor: 'white',
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    minHeight: 300,
  },
  trackpadHint: {
    color: '#999',
    fontSize: 16,
  },
  controlButtons: {
    backgroundColor: 'white',
    borderRadius: 15,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 15,
  },
  controlButton: {
    backgroundColor: '#667eea',
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: 8,
    minWidth: 80,
  },
  controlButtonText: {
    color: 'white',
    textAlign: 'center',
    fontSize: 14,
    fontWeight: 'bold',
  },
  scannerContainer: {
    flex: 1,
  },
  scannerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  scannerText: {
    color: 'white',
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 30,
  },
  cancelButton: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  cancelButtonText: {
    color: 'white',
    fontSize: 16,
  },
  keyboardModal: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    padding: 20,
  },
  keyboardContainer: {
    backgroundColor: 'white',
    borderRadius: 15,
    padding: 20,
  },
  keyboardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 15,
    textAlign: 'center',
  },
  keyboardInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 15,
    fontSize: 16,
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 15,
  },
  keyboardButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  keyboardButton: {
    backgroundColor: '#ccc',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  keyboardButtonText: {
    color: '#333',
    fontSize: 16,
  },
  keyboardSendButton: {
    backgroundColor: '#667eea',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  keyboardSendButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  button: {
    backgroundColor: '#667eea',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 20,
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  errorText: {
    color: 'red',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
  },
});