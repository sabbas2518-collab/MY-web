const fs = require('fs');
const zipcodes = require('zipcodes');

console.log("⏳ Building USPS Zone Matrix locally... (This takes 2 seconds)");

const matrix = {};

for (let i = 0; i < 1000; i++) {
  const origin = String(i).padStart(3, '0');
  
  // Use '01' as a representative ZIP for the 3-digit prefix
  let originLoc = zipcodes.lookup(origin + '01') || zipcodes.lookup(origin + '00');
  
  matrix[origin] = {};
  if (!originLoc) continue;

  for (let j = 0; j < 1000; j++) {
    const dest = String(j).padStart(3, '0');
    let destLoc = zipcodes.lookup(dest + '01') || zipcodes.lookup(dest + '00');
    
    if (!destLoc) continue;

    // Haversine distance calculation
    const R = 3958.8; // Earth radius in miles
    const dLat = (destLoc.latitude - originLoc.latitude) * Math.PI / 180;
    const dLon = (destLoc.longitude - originLoc.longitude) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(originLoc.latitude * Math.PI / 180) * Math.cos(destLoc.latitude * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    const dist = R * c;

    // USPS Zone Mapping based on distance
    let zone = 8;
    if (dist <= 50) zone = 1;
    else if (dist <= 150) zone = 2;
    else if (dist <= 300) zone = 3;
    else if (dist <= 600) zone = 4;
    else if (dist <= 1000) zone = 5;
    else if (dist <= 1400) zone = 6;
    else if (dist <= 1800) zone = 7;
    
    // Zone 9 for AK, HI, PR
    if (['AK','HI','PR'].includes(originLoc.state) || ['AK','HI','PR'].includes(destLoc.state)) {
      zone = 9;
    }

    matrix[origin][dest] = zone;
  }
}

// Save to the api folder
if (!fs.existsSync('api')) fs.mkdirSync('api');
fs.writeFileSync('api/zones.json', JSON.stringify(matrix));

console.log("✅ Successfully generated api/zones.json!");
console.log("👉 Now restart your server with 'vercel dev'");