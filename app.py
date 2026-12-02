import os
from flask import Flask, render_template, request, send_file, jsonify, send_from_directory
from weasyprint import HTML
from io import BytesIO
from flask_cors import CORS
from pypdf import PdfWriter, PdfReader
from supabase import create_client, Client

if os.name == 'nt':
    os.environ['WEASYPRINT_DLL_DIRECTORIES'] = r'E:\GTK3-Runtime Win64\bin'

app = Flask(__name__, static_folder='.', template_folder='.')
CORS(app)

# Supabase Setup
SUPABASE_URL = "YOUR_SUPABASE_URL"
SUPABASE_KEY = "YOUR_SUPABASE_SERVICE_ROLE_KEY"
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# ---------------------------------------------------------
# 1. SERVE THE FRONTEND (Replaces Vite/Vercel)
# ---------------------------------------------------------
@app.route('/')
def serve_index():
    return send_from_directory('.', 'index.html')

@app.route('/<path:path>')
def serve_static(path):
    return send_from_directory('.', path)

# ---------------------------------------------------------
# 2. DATABASE APIS (Replaces api/*.js)
# ---------------------------------------------------------
def get_user_email(req):
    # In production, verify the JWT from the Authorization header here
    # For now, we will use a placeholder or extract it from the request
    auth_header = req.headers.get('Authorization')
    if not auth_header: return None
    # In a real app, decode the JWT here using python-jose
    # For simplicity, we'll assume the frontend sends the email in a custom header during testing
    return req.headers.get('X-User-Email', 'your-email@example.com') 

@app.route('/api/trackings', methods=['GET', 'POST', 'DELETE'])
def handle_trackings():
    user_email = get_user_email(request)
    if not user_email: return jsonify({"error": "Unauthorized"}), 401

    if request.method == 'GET':
        res = supabase.table('trackings').select('*').eq('user_email', user_email).execute()
        series = {}
        for row in res.data:
            if row['series'] not in series:
                series[row['series']] = {"all": [], "used": {}, "history": [], "currentBatch": []}
            if row['status'] == 'history':
                series[row['series']]['history'].append(row['tracking_number'])
            else:
                series[row['series']]['all'].append(row['tracking_number'])
                if row['status'] == 'used':
                    series[row['series']]['used'][row['tracking_number']] = True
                    series[row['series']]['history'].append(row['tracking_number'])
        return jsonify({"series": series, "activeSeries": list(series.keys())[0] if series else ""})

    if request.method == 'POST':
        data = request.json.get('series', {})
        rows_to_upsert = []
        for series_name, s_data in data.items():
            for trk in s_data.get('all', []):
                rows_to_upsert.append({
                    "user_email": user_email, "series": series_name, 
                    "tracking_number": trk, "status": "used" if s_data['used'].get(trk) else "available"
                })
            for trk in s_data.get('history', []):
                if trk not in s_data.get('all', []):
                    rows_to_upsert.append({"user_email": user_email, "series": series_name, "tracking_number": trk, "status": "history"})
        
        if rows_to_upsert:
            supabase.table('trackings').upsert(rows_to_upsert, on_conflict='user_email,tracking_number').execute()
        return jsonify({"success": True})

    if request.method == 'DELETE':
        trk = request.json.get('tracking_number')
        supabase.table('trackings').delete().eq('user_email', user_email).eq('tracking_number', trk).execute()
        return jsonify({"success": True})

# Add /api/templates and /api/serials endpoints here following the same pattern...

# ---------------------------------------------------------
# 3. PDF GENERATION (Replaces Python Microservice)
# ---------------------------------------------------------
@app.route('/api/generate-pack', methods=['POST'])
def generate_pack():
    try:
        data = request.get_json()
        rows = data.get('rows', [])
        
        # 1. Generate Manifest
        manifest_html = render_template('templates/manifest_template.html', rows=rows)
        manifest_pdf = HTML(string=manifest_html).write_pdf()
        
        # 2. Generate Slips
        slips_html = render_template('templates/slip_template.html', rows=rows)
        slips_pdf = HTML(string=slips_html).write_pdf()
        
        # 3. Merge them
        writer = PdfWriter()
        for page in PdfReader(BytesIO(manifest_pdf)).pages: writer.add_page(page)
        for page in PdfReader(BytesIO(slips_pdf)).pages: writer.add_page(page)
            
        out_pdf = BytesIO()
        writer.write(out_pdf)
        out_pdf.seek(0)
        
        return send_file(out_pdf, mimetype='application/pdf', as_attachment=True, download_name='Batch_Pack.pdf')
    except Exception as e:
        print(f"Error: {str(e)}")
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    app.run(debug=True, port=5000) # Running everything on port 5000!