FROM python:3.10

RUN apt-get update &&\
    apt-get -y install locales poppler-utils ca-certificates &&\
    localedef -f UTF-8 -i ja_JP ja_JP.UTF-8
ENV LANG ja_JP.UTF-8
ENV LANGUAGE ja_JP:ja
ENV LC_ALL ja_JP.UTF-8
ENV TZ JST-9
ENV TERM xterm

# SSL証明書の更新
RUN update-ca-certificates

RUN pip install --upgrade pip

# Poetryのインストールと仮想環境を生成しないようにする設定
RUN pip install poetry \
    && poetry config virtualenvs.create false

RUN mkdir /workspace
WORKDIR /workspace

COPY ./pyproject.toml ./poetry.lock ./README.md /workspace/
COPY ./knowledge_transfer /workspace/knowledge_transfer/

RUN cd /workspace && poetry install
