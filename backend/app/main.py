from fastapi import FastAPI
app=FastAPI(title="Vocamart AI API")

@app.get("/health")
def health_check():
    return {"status": "ok"}