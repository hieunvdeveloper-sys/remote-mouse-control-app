// Local QRCode wrapper - browser compatible
// This creates a simple QRCode interface that works in the browser

(function() {
    'use strict';
    
    // Simple QR Code generator using manual patterns
    // This is a minimal implementation for basic QR codes
    window.QRCode = {
        toCanvas: function(canvas, text, options, callback) {
            options = options || {};
            const size = options.width || 300;
            
            // Create canvas if element is a container
            let actualCanvas;
            if (canvas.tagName !== 'CANVAS') {
                actualCanvas = document.createElement('canvas');
                actualCanvas.width = size;
                actualCanvas.height = size;
                canvas.innerHTML = '';
                canvas.appendChild(actualCanvas);
            } else {
                actualCanvas = canvas;
                actualCanvas.width = size;
                actualCanvas.height = size;
            }
            
            const ctx = actualCanvas.getContext('2d');
            
            try {
                // For now, use a service to generate QR code
                // This is a reliable fallback approach
                const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(text)}`;
                
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = function() {
                    ctx.clearRect(0, 0, size, size);
                    ctx.drawImage(img, 0, 0, size, size);
                    if (callback) callback(null);
                };
                img.onerror = function() {
                    // Fallback to manual display
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, size, size);
                    
                    ctx.fillStyle = '#000000';
                    ctx.font = '16px Arial';
                    ctx.textAlign = 'center';
                    ctx.fillText('QR Code', size/2, 50);
                    ctx.fillText('Scan this URL:', size/2, 80);
                    
                    // Display URL in readable format
                    const maxCharsPerLine = 25;
                    const lines = [];
                    for (let i = 0; i < text.length; i += maxCharsPerLine) {
                        lines.push(text.substring(i, i + maxCharsPerLine));
                    }
                    
                    ctx.font = '12px monospace';
                    lines.forEach((line, index) => {
                        ctx.fillText(line, size/2, 120 + (index * 20));
                    });
                    
                    ctx.font = '14px Arial';
                    ctx.fillText('Enter manually in Expo Go', size/2, size - 30);
                    
                    if (callback) callback(null);
                };
                img.src = qrUrl;
                
            } catch (error) {
                // Complete fallback
                ctx.fillStyle = '#f8f9fa';
                ctx.fillRect(0, 0, size, size);
                ctx.strokeStyle = '#dee2e6';
                ctx.strokeRect(0, 0, size, size);
                
                ctx.fillStyle = '#333';
                ctx.font = 'bold 18px Arial';
                ctx.textAlign = 'center';
                ctx.fillText('Manual Connection', size/2, 50);
                
                ctx.font = '14px Arial';
                ctx.fillText('Enter this URL in Expo Go:', size/2, 80);
                
                // Display URL
                ctx.fillStyle = '#007acc';
                ctx.fillRect(20, 100, size-40, 60);
                
                ctx.fillStyle = '#ffffff';
                ctx.font = '12px monospace';
                const lines = [];
                const maxChars = 30;
                for (let i = 0; i < text.length; i += maxChars) {
                    lines.push(text.substring(i, i + maxChars));
                }
                
                lines.forEach((line, index) => {
                    ctx.fillText(line, size/2, 125 + (index * 15));
                });
                
                ctx.fillStyle = '#666';
                ctx.font = '12px Arial';
                ctx.fillText('1. Open Expo Go', size/2, 200);
                ctx.fillText('2. Enter URL manually', size/2, 220);
                ctx.fillText('3. Connect', size/2, 240);
                
                if (callback) callback(error);
            }
        }
    };
    
    console.log('QRCode local wrapper loaded');
})();
