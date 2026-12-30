FROM eclipse-temurin:17-jre-jammy
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    curl fontconfig fonts-dejavu-core tesseract-ocr tesseract-ocr-chi-sim tesseract-ocr-eng \
    && tesseract --list-langs | grep -Fx chi_sim && tesseract --list-langs | grep -Fx eng \
    && apt-get clean && useradd --system --create-home app && install -d -o app -g app /app /app/logs
WORKDIR /app
ENV LIBRARY_LINUX_OCR=true
USER app
ENTRYPOINT ["java","-Xmx384m","-jar","/app/app.jar"]
